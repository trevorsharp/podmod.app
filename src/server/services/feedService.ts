import { sourceFeedCache, SourceFeedError, SourceUnavailableError } from "./sourceFeedService";
import { mergeFeeds, parseFeed } from "./xmlService";
import { CapacityError, createWorkloadLimit, waitForWork } from "./workloadService";
import { decompressModConfig } from "./compressionService";
import { processFeed, FeedProcessingError } from "./feedProcessingService";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

const feedBatchTimeoutMs = 60_000;
const maxCombinedFeedSizeBytes = 50 * 1024 * 1024;
const maxConcurrentSourceFetches = 4;
const maxNestedDepth = 8;
const maxExpandedSources = 400;

type FeedStats = {
  sourceLoads: number;
  nestedFeeds: number;
  cacheHits: number;
  failedSources: number;
  staleSources: number;
  backoffSkips: number;
};

type FeedContext = {
  controller: AbortController;
  origin?: string;
  chain: Set<string>;
  bytes: { input: number; nested: number };
  limitSources: ReturnType<typeof createWorkloadLimit>;
  stats: FeedStats;
};

const createFeedService = ({
  loadSource = sourceFeedCache.load,
  process = processFeed,
  decode = decompressModConfig,
  timeoutMs = feedBatchTimeoutMs,
} = {}) => {
  const withContext = async <T>(
    origin: string | undefined,
    feedId: string | undefined,
    operation: (context: FeedContext) => Promise<T>,
  ) => {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(new SourceFeedError("Request timed out")),
      timeoutMs,
    );
    const context: FeedContext = {
      controller,
      origin,
      chain: new Set(feedId ? [feedId.toLowerCase()] : []),
      bytes: { input: 0, nested: 0 },
      limitSources: createWorkloadLimit(maxConcurrentSourceFetches, maxExpandedSources),
      stats: {
        sourceLoads: 0,
        nestedFeeds: 0,
        cacheHits: 0,
        failedSources: 0,
        staleSources: 0,
        backoffSkips: 0,
      },
    };
    try {
      return await waitForWork(operation(context), controller.signal);
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
  };

  const load = async (url: string, allowStale: boolean, context: FeedContext) => {
    context.controller.signal.throwIfAborted();
    if (++context.stats.sourceLoads > maxExpandedSources) {
      const error = new SourceFeedError("Nested feeds contain too many sources.");
      context.controller.abort(error);
      throw error;
    }
    const target = new URL(url);
    const match = /^\/([\da-f]+)\/feed$/i.exec(target.pathname);
    const feedId = match?.[1];
    if (context.origin && target.origin === context.origin && feedId) {
      const identity = feedId.toLowerCase();
      if (context.chain.has(identity) || context.chain.size >= maxNestedDepth) {
        throw new SourceFeedError("Nested feed dependency is cyclic or too deep.", {
          sourceUrl: url,
        });
      }
      context.stats.nestedFeeds++;
      const childConfig = decode(feedId);
      if (!childConfig) throw new SourceFeedError("Invalid nested feed id.", { sourceUrl: url });
      const childContext = { ...context, chain: new Set([...context.chain, identity]) };
      const result = await render(childConfig, feedId, context.origin, childContext);
      const bytes = Buffer.byteLength(result.feed);
      context.bytes.nested += bytes;
      if (context.bytes.nested > maxCombinedFeedSizeBytes) {
        const error = new SourceFeedError("Nested feeds are too large to load together.");
        context.controller.abort(error);
        throw error;
      }
      return { text: result.feed };
    }
    try {
      return await waitForWork(
        context.limitSources(() => {
          context.controller.signal.throwIfAborted();
          return loadSource(url, {
            allowStale,
            signal: context.controller.signal,
            onBytes: (bytes) => {
              context.bytes.input += bytes;
              if (context.bytes.input > maxCombinedFeedSizeBytes) {
                const error = new SourceFeedError("Source feeds are too large to load together.");
                context.controller.abort(error);
                throw error;
              }
            },
            onStatus: (status) => {
              if (status === "hit") context.stats.cacheHits++;
              if (status === "stale") context.stats.staleSources++;
            },
          });
        }),
        context.controller.signal,
      );
    } catch (error) {
      if (!context.controller.signal.aborted && !(error instanceof CapacityError)) {
        context.stats.failedSources++;
        if (error instanceof SourceUnavailableError) context.stats.backoffSkips++;
      }
      throw error;
    }
  };

  const fetchBatch = async (urls: string[], allowPartial: boolean, context: FeedContext) => {
    const feeds: Array<FeedData | undefined> = [];
    let nextIndex = 0;
    let firstError: unknown;
    const worker = async () => {
      while (nextIndex < urls.length && !context.controller.signal.aborted) {
        const index = nextIndex++;
        const url = urls[index];
        if (url === undefined) return;
        try {
          const source = await load(url, allowPartial, context);
          context.controller.signal.throwIfAborted();
          const feed = "parsed" in source && source.parsed ? source.parsed : parseFeed(source.text);
          if (!feed)
            throw new SourceFeedError("Not a supported RSS podcast feed", { sourceUrl: url });
          feeds[index] = feed;
        } catch (error) {
          if (error instanceof CapacityError || error instanceof FeedProcessingError) throw error;
          firstError ??= error;
          if (error instanceof SourceUnavailableError) {
            firstError = error;
          }
          if (!allowPartial) throw error;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(urls.length, maxConcurrentSourceFetches) }, worker),
    );
    if (context.controller.signal.aborted) throw context.controller.signal.reason;
    const [firstFeed, ...otherFeeds] = feeds.filter((feed): feed is FeedData => feed !== undefined);
    if (!firstFeed) {
      if (firstError instanceof SourceFeedError || firstError instanceof SourceUnavailableError)
        throw firstError;
      throw new SourceFeedError("Could not load source feeds");
    }
    return mergeFeeds(firstFeed, otherFeeds);
  };

  const render = async (
    config: ModConfig,
    feedId: string,
    origin: string,
    context: FeedContext,
  ) => {
    const startedAt = performance.now();
    const feed = await fetchBatch(config.sources, true, context);
    const fetchMs = Math.round(performance.now() - startedAt);
    const inputItems = feed.rss.channel.item.length;
    const processingStartedAt = performance.now();
    const result = await process(
      { feed, modConfig: config, feedId, baseUrl: origin },
      context.controller.signal,
    );
    return {
      ...result,
      fetchMs,
      processingMs: Math.round(performance.now() - processingStartedAt),
      inputItems,
      inputBytes: context.bytes.input,
      stats: { ...context.stats },
    };
  };

  const fetchFeedData = (
    urls: string[],
    { allowPartial = false, origin }: { allowPartial?: boolean; origin?: string } = {},
  ) => withContext(origin, undefined, (context) => fetchBatch(urls, allowPartial, context));

  const renderFeed = (config: ModConfig, feedId: string, origin: string) =>
    withContext(origin, feedId, (context) => render(config, feedId, origin, context));

  return { fetchFeedData, renderFeed };
};

const { fetchFeedData, renderFeed } = createFeedService();

export { createFeedService, fetchFeedData, renderFeed, SourceFeedError };

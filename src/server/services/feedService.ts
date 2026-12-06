import { sourceFeedCache, SourceFeedError } from "./sourceFeedService";
import { mergeFeeds, parseFeed } from "./xmlService";
import { CapacityError, waitForSharedWork } from "./workloadService";
import { SourceUnavailableError } from "./originCircuitService";
import { decompressModConfig } from "./compressionService";
import { processFeedDetailed, FeedProcessingError } from "./feedProcessingService";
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
  sharedFetches: number;
  staleSources: number;
  backoffSkips: number;
};

type FeedContext = {
  controller: AbortController;
  origin?: string;
  chain: Set<string>;
  nested: Map<string, Promise<{ text: string; bytes: number }>>;
  dependencies: Map<string, Set<string>>;
  nestedBytes: { value: number };
  stats: FeedStats;
};

const createFeedService = ({
  loadSource = sourceFeedCache.load,
  process = processFeedDetailed,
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
      nested: new Map(),
      dependencies: new Map(),
      nestedBytes: { value: 0 },
      stats: {
        sourceLoads: 0,
        nestedFeeds: 0,
        cacheHits: 0,
        sharedFetches: 0,
        staleSources: 0,
        backoffSkips: 0,
      },
    };
    try {
      return await operation(context);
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
      const parent = [...context.chain].at(-1);
      const pendingIds = [identity];
      const visited = new Set<string>();
      let cyclic = context.chain.has(identity);
      while (pendingIds.length) {
        const id = pendingIds.pop();
        if (!id || visited.has(id)) continue;
        if (id === parent) cyclic = true;
        visited.add(id);
        pendingIds.push(...(context.dependencies.get(id) ?? []));
      }
      if (cyclic || context.chain.size >= maxNestedDepth) {
        throw new SourceFeedError("Nested feed dependency is cyclic or too deep.", {
          sourceUrl: url,
        });
      }
      if (parent) {
        const children = context.dependencies.get(parent) ?? new Set<string>();
        children.add(identity);
        context.dependencies.set(parent, children);
      }
      context.stats.nestedFeeds++;
      let pending = context.nested.get(feedId);
      if (!pending) {
        const childConfig = decode(feedId);
        if (!childConfig) throw new SourceFeedError("Invalid nested feed id.", { sourceUrl: url });
        const childContext = { ...context, chain: new Set([...context.chain, identity]) };
        pending = render(childConfig, feedId, context.origin, childContext).then((result) => {
          const bytes = Buffer.byteLength(result.feed);
          context.nestedBytes.value += bytes;
          if (context.nestedBytes.value > maxCombinedFeedSizeBytes) {
            const error = new SourceFeedError("Nested feeds are too large to load together.");
            context.controller.abort(error);
            throw error;
          }
          return { text: result.feed, bytes };
        });
        context.nested.set(feedId, pending);
      }
      return waitForSharedWork(pending, context.controller.signal);
    }
    return waitForSharedWork(
      loadSource(url, {
        allowStale,
        onStatus: (status) => {
          if (status === "hit") context.stats.cacheHits++;
          if (status === "shared") context.stats.sharedFetches++;
          if (status === "stale") context.stats.staleSources++;
        },
      }),
      context.controller.signal,
    );
  };

  const fetchBatch = async (urls: string[], allowPartial: boolean, context: FeedContext) => {
    const feeds: Array<FeedData | undefined> = [];
    let nextIndex = 0;
    let bytes = 0;
    let firstError: unknown;
    const worker = async () => {
      while (nextIndex < urls.length && !context.controller.signal.aborted) {
        const index = nextIndex++;
        const url = urls[index];
        if (url === undefined) return;
        try {
          const source = await load(url, allowPartial, context);
          context.controller.signal.throwIfAborted();
          bytes += source.bytes;
          if (bytes > maxCombinedFeedSizeBytes) {
            const error = new SourceFeedError("Source feeds are too large to load together.");
            context.controller.abort(error);
            throw error;
          }
          const feed = parseFeed(source.text);
          if (!feed)
            throw new SourceFeedError("Not a supported RSS podcast feed", { sourceUrl: url });
          feeds[index] = feed;
        } catch (error) {
          if (error instanceof CapacityError || error instanceof FeedProcessingError) throw error;
          firstError ??= error;
          if (error instanceof SourceUnavailableError) {
            context.stats.backoffSkips++;
            firstError = error;
          }
          if (error instanceof SourceFeedError) bytes += error.bytesRead;
          if (bytes > maxCombinedFeedSizeBytes) {
            context.controller.abort(
              new SourceFeedError("Source feeds are too large to load together."),
            );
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
      if (
        firstError instanceof SourceFeedError ||
        firstError instanceof SourceUnavailableError ||
        firstError instanceof CapacityError
      )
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
    const result = await waitForSharedWork(
      process({ feed, modConfig: config, feedId, baseUrl: origin }, context.controller.signal),
      context.controller.signal,
    );
    return { ...result, fetchMs, inputItems, stats: { ...context.stats } };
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
export type { FeedStats };

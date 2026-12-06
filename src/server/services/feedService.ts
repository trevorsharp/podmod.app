import { sourceFeedCache, SourceFeedError } from "./sourceFeedService";
import { mergeFeeds, parseFeed } from "./xmlService";
import { CapacityError, waitForSharedWork } from "./workloadService";
import type { FeedData } from "@shared/types/FeedData";

const feedBatchTimeoutMs = 60_000;
const maxCombinedFeedSizeBytes = 50 * 1024 * 1024;
const maxConcurrentSourceFetches = 4;

const fetchFeedData = async (urls: string[], { allowPartial = false } = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error("Request timed out")),
    feedBatchTimeoutMs,
  );
  const feeds: Array<FeedData | undefined> = [];
  let nextIndex = 0;
  let bytes = 0;
  let firstError: unknown;

  const accountBytes = (count: number) => {
    bytes += count;
    if (bytes > maxCombinedFeedSizeBytes) {
      const error = new SourceFeedError("Source feeds are too large to load together.");
      controller.abort(error);
      return false;
    }
    return true;
  };

  const worker = async () => {
    while (nextIndex < urls.length && !controller.signal.aborted) {
      const index = nextIndex++;
      const url = urls[index];
      if (url === undefined) return;
      try {
        const source = await waitForSharedWork(
          sourceFeedCache.load(url, { allowStale: allowPartial }),
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (!accountBytes(source.bytes)) throw controller.signal.reason;
        const feed = parseFeed(source.text);
        if (!feed) {
          throw new SourceFeedError("Not a supported RSS podcast feed", { sourceUrl: url });
        }
        feeds[index] = feed;
      } catch (error) {
        firstError ??= error;
        if (error instanceof SourceFeedError) accountBytes(error.bytesRead);
        if (!allowPartial) throw error;
      }
    }
  };

  try {
    await Promise.all(
      Array.from({ length: Math.min(urls.length, maxConcurrentSourceFetches) }, worker),
    );
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }

  const [firstFeed, ...otherFeeds] = feeds.filter((feed): feed is FeedData => feed !== undefined);
  if (!firstFeed) {
    if (firstError instanceof SourceFeedError || firstError instanceof CapacityError) {
      throw firstError;
    }
    throw new SourceFeedError("Could not load source feeds");
  }

  return mergeFeeds(firstFeed, otherFeeds);
};

export { fetchFeedData, SourceFeedError };

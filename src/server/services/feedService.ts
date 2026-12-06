import { XMLBuilder, XMLParser } from "fast-xml-parser";
import feedSchema from "@shared/schemas/feed";
import type { X2jOptions, XmlBuilderOptions } from "fast-xml-parser";
import type { FeedData } from "@shared/types/FeedData";

const xmlOptions: Partial<X2jOptions> & Partial<XmlBuilderOptions> = {
  ignoreAttributes: false,
  attributeNamePrefix: "_",
  allowBooleanAttributes: true,
  cdataPropName: "cdata",
  suppressBooleanAttributes: false,
  parseTagValue: false,
};

const parser = new XMLParser(xmlOptions);
const builder = new XMLBuilder(xmlOptions);
const feedFetchTimeoutMs = 15_000;
const feedBatchTimeoutMs = 60_000;
const maxFeedSizeBytes = 25 * 1024 * 1024;
const maxCombinedFeedSizeBytes = 50 * 1024 * 1024;
const maxConcurrentSourceFetches = 4;

type FeedBatch = {
  controller: AbortController;
  bytes: number;
  error?: Error;
};

const buildFeed = (feed: FeedData, feedId: string, baseUrl?: string) => {
  if (baseUrl) {
    const atomLinks = feed.rss.channel["atom:link"];
    if (atomLinks) {
      const links = Array.isArray(atomLinks) ? atomLinks : [atomLinks];
      links
        .filter((link) => link._rel === "self" || links.length === 1)
        .forEach((link) => {
          link._href = `${baseUrl}/${feedId}/feed`;
        });
    }

    feed.rss.channel.link = `${baseUrl}/${feedId}`;
  }

  return builder.build(feed);
};

const fetchFeedData = async (
  urls: string[],
  {
    allowPartial = false,
    onPartialFailure,
  }: { allowPartial?: boolean; onPartialFailure?: () => void } = {},
) => {
  const batch: FeedBatch = { controller: new AbortController(), bytes: 0 };
  const timeout = setTimeout(() => {
    batch.error = new Error("Request timed out");
    batch.controller.abort();
  }, feedBatchTimeoutMs);
  const feeds: Array<FeedData | undefined> = [];
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < urls.length && !batch.controller.signal.aborted) {
      const index = nextIndex++;
      const url = urls[index];
      if (url === undefined) return;
      try {
        feeds[index] = await fetchSourceFeed(url, batch);
      } catch (error) {
        if (!allowPartial) throw error;
        onPartialFailure?.();
      }
    }
  };
  try {
    await Promise.all(
      Array.from({ length: Math.min(urls.length, maxConcurrentSourceFetches) }, worker),
    );
  } finally {
    clearTimeout(timeout);
    batch.controller.abort();
  }

  const [firstFeed, ...otherFeeds] = feeds.filter((feed): feed is FeedData => feed !== undefined);
  if (!firstFeed) throw new SourceFeedError(batch.error?.message ?? "Could not load source feeds");

  return mergeFeeds(firstFeed, otherFeeds);
};

const fetchSourceFeed = async (urlString: string, batch: FeedBatch) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  batch.controller.signal.addEventListener("abort", abort, { once: true });
  if (batch.controller.signal.aborted) abort();
  const timeout = setTimeout(() => controller.abort(), feedFetchTimeoutMs);
  try {
    const response = await fetch(new URL(urlString), {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
    const feed = parseFeed(await readFeedResponse(response, urlString, batch));
    if (!feed) throw new Error("Not a supported RSS podcast feed");
    return feed;
  } catch (error) {
    console.error(`Could not fetch feed ${urlString}`, error);
    const reason =
      batch.error?.message ??
      (error instanceof Error && error.name !== "AbortError" ? error.message : "Request timed out");
    const message = /getaddrinfo|ENOTFOUND|EAI_AGAIN/i.test(reason)
      ? "Could not find this website. Check the URL."
      : reason;
    throw new SourceFeedError(`Could not load ${urlString}: ${message}`, urlString, message);
  } finally {
    clearTimeout(timeout);
    batch.controller.signal.removeEventListener("abort", abort);
    controller.abort();
  }
};

class SourceFeedError extends Error {
  constructor(
    message: string,
    readonly sourceUrl?: string,
    readonly reason = message,
  ) {
    super(message);
  }
}

const readFeedResponse = async (response: Response, urlString: string, batch: FeedBatch) => {
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxFeedSizeBytes) {
    throw new Error(`Feed ${urlString} is larger than ${maxFeedSizeBytes} bytes`);
  }

  if (!response.body) return response.text();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let complete = false;

  try {
    while (true) {
      if (batch.error) throw batch.error;
      batch.controller.signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        break;
      }

      totalBytes += value.byteLength;
      batch.bytes += value.byteLength;
      if (batch.bytes > maxCombinedFeedSizeBytes) {
        batch.error = new Error("Source feeds are too large to load together.");
        batch.controller.abort();
        throw batch.error;
      }
      if (totalBytes > maxFeedSizeBytes) {
        throw new Error(`Feed ${urlString} exceeded ${maxFeedSizeBytes} bytes`);
      }

      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }

  const feedBytes = new Uint8Array(totalBytes);
  let offset = 0;
  chunks.forEach((chunk) => {
    feedBytes.set(chunk, offset);
    offset += chunk.byteLength;
  });

  return new TextDecoder().decode(feedBytes);
};

const parseFeed = (rawFeed: string): FeedData | undefined => {
  const parsedFeed = parser.parse(rawFeed) as unknown;
  const { data: feedData, success } = feedSchema.safeParse(parsedFeed);
  return success ? feedData : undefined;
};

const mergeFeeds = (mainFeed: FeedData, additionalFeeds: FeedData[]) => {
  if (additionalFeeds.length === 0) return mainFeed;

  const newFeed: FeedData = feedSchema.parse(JSON.parse(JSON.stringify(mainFeed)));

  additionalFeeds.forEach((feed) => {
    newFeed.rss = { ...feed.rss, ...newFeed.rss };
    const newItems = feed.rss.channel.item.filter(
      (newItem) =>
        newFeed.rss.channel.item.findIndex(
          (existingItem) =>
            newItem.enclosure?._url !== undefined &&
            newItem.enclosure._url === existingItem.enclosure?._url,
        ) === -1,
    );
    newFeed.rss.channel.item.push(...newItems);
  });

  return newFeed;
};

export { buildFeed, fetchFeedData, SourceFeedError };

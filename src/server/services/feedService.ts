import { XMLBuilder, XMLParser } from "fast-xml-parser";
import feedSchema from "@shared/schemas/feed";
import env from "../../env";
import { createSourceFeedCache } from "./sourceFeedCache";
import { fetchSourceFeedText } from "./sourceUrlService";
import getErrorMessage from "../getErrorMessage";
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
const feedFetchTimeoutMs = 10_000;
const maxConcurrentSourceFetches = 4;
const sourceFeedCache = createSourceFeedCache({
  ttlSeconds: env.SOURCE_FEED_CACHE_TTL_SECONDS,
  maxBytes: env.SOURCE_FEED_CACHE_MAX_BYTES,
  maxEntries: env.SOURCE_FEED_CACHE_MAX_ENTRIES,
});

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

const fetchFeedData = async (urls: string[], { skipFailedSources = false } = {}) => {
  const feeds: FeedData[] = [];
  for (let index = 0; index < urls.length; index += maxConcurrentSourceFetches) {
    const results = await Promise.all(
      urls.slice(index, index + maxConcurrentSourceFetches).map((url) =>
        fetchSourceFeed(url).catch((error: unknown) => {
          if (!skipFailedSources) throw error;
          return undefined;
        }),
      ),
    );
    feeds.push(...results.filter((feed): feed is FeedData => feed !== undefined));
  }

  const [firstFeed, ...otherFeeds] = feeds;
  if (!firstFeed) throw new SourceFeedError("Could not load source feeds");

  return mergeFeeds(firstFeed, otherFeeds);
};

const fetchSourceFeed = async (urlString: string) => {
  const url = new URL(urlString);
  url.hash = "";
  return sourceFeedCache
    .get(url.href, () => loadSourceFeed(url.href))
    .catch((error: unknown) => {
      throw new SourceFeedError(getErrorMessage(error), urlString);
    });
};

const loadSourceFeed = async (urlString: string) => {
  const controller = new AbortController();
  const signal = controller.signal;
  const timeout = setTimeout(
    () => controller.abort(new Error("Request timed out")),
    feedFetchTimeoutMs,
  );
  try {
    const text = await fetchSourceFeedText(urlString, signal);
    signal.throwIfAborted();
    const feed = parseFeed(text);
    if (!feed) {
      throw new Error("Not a supported RSS podcast feed");
    }
    return feed;
  } catch (error) {
    const failure = signal.aborted ? signal.reason : error;
    console.warn(
      `Could not fetch feed from ${new URL(urlString).hostname}: ${getErrorMessage(failure)}`,
    );
    throw failure;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
};

class SourceFeedError extends Error {
  constructor(
    message: string,
    readonly sourceUrl?: string,
  ) {
    super(message);
    this.name = "SourceFeedError";
  }
}

const parseFeed = (rawFeed: string): FeedData | undefined => {
  let parsedFeed: unknown;
  try {
    parsedFeed = parser.parse(rawFeed);
  } catch {
    throw new Error("Source returned invalid XML");
  }
  const { data: feedData, success } = feedSchema.safeParse(parsedFeed);
  return success ? feedData : undefined;
};

const mergeFeeds = (mainFeed: FeedData, additionalFeeds: FeedData[]) => {
  additionalFeeds.forEach((feed) => {
    mainFeed.rss = { ...feed.rss, ...mainFeed.rss };
    const newItems = feed.rss.channel.item.filter(
      (newItem) =>
        mainFeed.rss.channel.item.findIndex(
          (existingItem) =>
            newItem.enclosure?._url !== undefined &&
            newItem.enclosure._url === existingItem.enclosure?._url,
        ) === -1,
    );
    mainFeed.rss.channel.item.push(...newItems);
  });

  return mainFeed;
};

export { buildFeed, fetchFeedData, SourceFeedError };

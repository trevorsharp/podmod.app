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

const parseFeed = (rawFeed: string): FeedData | undefined => {
  if (/<!DOCTYPE/i.test(rawFeed) || /<!ENTITY/i.test(rawFeed)) return undefined;
  try {
    const parsedFeed = parser.parse(rawFeed) as unknown;
    const { data: feedData, success } = feedSchema.safeParse(parsedFeed);
    return success ? feedData : undefined;
  } catch {
    return undefined;
  }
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

export { buildFeed, parseFeed, mergeFeeds };

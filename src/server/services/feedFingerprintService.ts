import { createHash } from "node:crypto";
import getValue from "@shared/utils/getValue";
import type { FeedData } from "@shared/types/FeedData";

const getFeedFingerprint = (feed: FeedData) => {
  const hash = createHash("sha256");
  const channel = feed.rss.channel;
  hash.update(
    JSON.stringify([getValue(channel.title), channel.link, channel["itunes:image"]?._href]),
  );
  for (const item of channel.item) {
    hash.update(
      JSON.stringify([
        item.guid,
        getValue(item.title),
        item["itunes:title"] ? getValue(item["itunes:title"]) : undefined,
        item.enclosure?._url,
        item.pubDate,
        item["itunes:duration"],
      ]),
    );
  }
  return hash.digest("hex");
};

export { getFeedFingerprint };

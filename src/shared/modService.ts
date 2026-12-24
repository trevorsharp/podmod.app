import superjson from "superjson";
import getValue from "@shared/utils/getValue";
import parseDuration from "@shared/utils/parseDuration";
import type { FeedData } from "@shared/types/FeedData";
import type { FeedItem } from "@shared/types/FeedItem";
import type { ModConfig } from "@shared/types/ModConfig";

declare global {
  interface String {
    replaceRegex(regex: RegExp, replacementText: string): string;
  }
}

const maxTextLength = 500;

const assertTextLength = (text: string) => {
  if (text.length > maxTextLength) {
    throw new Error(`Episode titles must contain at most ${maxTextLength} characters`);
  }
};

Object.defineProperty(String.prototype, "replaceRegex", {
  value: function (regex: RegExp, replacementText: string) {
    assertTextLength(this as string);
    const text = regex.global
      ? (this as string).replaceAll(regex, replacementText)
      : (this as string).replace(regex, replacementText);
    assertTextLength(text);
    return text;
  },
  writable: true,
  configurable: true,
});

const applyMods = (feed: FeedData, modConfig: ModConfig) => {
  const newFeed = superjson.deserialize<FeedData>(superjson.serialize(feed));

  const channel = newFeed.rss.channel;

  if (modConfig.title) {
    channel.title = { cdata: modConfig.title };
  }

  if (modConfig.imageUrl) {
    channel["itunes:image"] = { ...channel["itunes:image"], _href: modConfig.imageUrl };
  }

  modConfig.mods?.forEach((mod) => {
    if (mod.type === "day-of-week") {
      const formatter = new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        timeZone: mod.timeZone,
      });
      channel.item = channel.item.filter((item) => {
        const date = new Date(item.pubDate ?? "");
        return (
          Number.isFinite(date.getTime()) &&
          mod.days.some((day) => day === formatter.format(date).toLowerCase())
        );
      });
    }

    if (mod.type === "includes-text")
      channel.item = channel.item.filter((item) =>
        getValue(item.title).toLowerCase().includes(mod.text.toLowerCase()),
      );

    if (mod.type === "excludes-text")
      channel.item = channel.item.filter(
        (item) => !getValue(item.title).toLowerCase().includes(mod.text.toLowerCase()),
      );

    if (mod.type === "replace-text")
      channel.item = channel.item.map((item) =>
        updateTitle(
          item,
          getValue(item.title).replaceRegex(
            new RegExp(mod.text.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), "ig"),
            mod.replace,
          ),
        ),
      );

    if (mod.type === "remove-text")
      channel.item = channel.item.map((item) =>
        updateTitle(
          item,
          getValue(item.title).replaceRegex(
            new RegExp(mod.text.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), "ig"),
            "",
          ),
        ),
      );

    if (mod.type === "prepend-text")
      channel.item = channel.item.map((item) =>
        updateTitle(item, getValue(item.title).replaceRegex(new RegExp("^", "ig"), `${mod.text} `)),
      );

    if (mod.type === "append-text")
      channel.item = channel.item.map((item) =>
        updateTitle(item, getValue(item.title).replaceRegex(new RegExp("$", "ig"), ` ${mod.text}`)),
      );

    if (mod.type === "matches-regex")
      channel.item = channel.item.filter(
        (item) => getValue(item.title).match(new RegExp(mod.regex, mod.regexFlags)) !== null,
      );

    if (mod.type === "replace-regex")
      channel.item = channel.item.map((item) =>
        updateTitle(
          item,
          getValue(item.title).replaceRegex(new RegExp(mod.regex, mod.regexFlags), mod.replace),
        ),
      );

    if (mod.type === "remove-regex")
      channel.item = channel.item.map((item) =>
        updateTitle(
          item,
          getValue(item.title).replaceRegex(new RegExp(mod.regex, mod.regexFlags), ""),
        ),
      );

    if (mod.type === "minimum-duration")
      channel.item = channel.item.filter(
        (item) =>
          (parseDuration(item["itunes:duration"]) ?? 0) >= getSeconds(mod.duration, mod.units),
      );

    if (mod.type === "maximum-duration")
      channel.item = channel.item.filter(
        (item) =>
          (parseDuration(item["itunes:duration"]) ?? Infinity) <=
          getSeconds(mod.duration, mod.units),
      );
  });

  return newFeed;
};

const updateTitle = (item: FeedItem, title: string): FeedItem => ({
  ...item,
  title: { cdata: title.trim() },
  "itunes:title": { cdata: title.trim() },
});

const getSeconds = (duration: number, units: "seconds" | "minutes" | "hours") => {
  switch (units) {
    case "seconds":
      return duration;
    case "minutes":
      return duration * 60;
    case "hours":
      return duration * 3600;
  }
};

export { applyMods };

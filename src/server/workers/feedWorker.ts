import { parentPort } from "node:worker_threads";
import { applyMods } from "@shared/modService";
import { buildFeed } from "../services/xmlService";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

type FeedJob = {
  feed: FeedData;
  modConfig: ModConfig;
  feedId: string;
  baseUrl: string;
};

type FeedResult = { feed: string } | { error: string };

parentPort?.once("message", ({ feed, modConfig, feedId, baseUrl }: FeedJob) => {
  try {
    parentPort?.postMessage({
      feed: buildFeed(applyMods(feed, modConfig), feedId, baseUrl),
    } satisfies FeedResult);
  } catch {
    parentPort?.postMessage({ error: "Could not process this feed." } satisfies FeedResult);
  }
});

export type { FeedJob, FeedResult };

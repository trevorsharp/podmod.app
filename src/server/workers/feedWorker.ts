import { parentPort } from "node:worker_threads";
import { applyMods } from "@shared/modService";
import { buildFeed } from "../services/xmlService";
import { getFeedFingerprint } from "../services/feedFingerprintService";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

type FeedJob = {
  feed: FeedData;
  modConfig: ModConfig;
  feedId: string;
  baseUrl: string;
};

type ProcessedFeed = {
  feed: string;
  outputItems: number;
  fingerprint: string;
  modifyMs: number;
  buildMs: number;
};
type FeedResult = ProcessedFeed | { error: string };

parentPort?.on("message", ({ feed, modConfig, feedId, baseUrl }: FeedJob) => {
  try {
    const startedAt = performance.now();
    const modified = applyMods(feed, modConfig);
    const modifyMs = Math.round(performance.now() - startedAt);
    const buildStartedAt = performance.now();
    const xml = buildFeed(modified, feedId, baseUrl);
    parentPort?.postMessage({
      feed: xml,
      outputItems: modified.rss.channel.item.length,
      fingerprint: getFeedFingerprint(modified),
      modifyMs,
      buildMs: Math.round(performance.now() - buildStartedAt),
    } satisfies FeedResult);
  } catch {
    parentPort?.postMessage({ error: "Could not process this feed." } satisfies FeedResult);
  }
});

export type { FeedJob, FeedResult, ProcessedFeed };

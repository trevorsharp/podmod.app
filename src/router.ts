import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { createHash } from "node:crypto";
import { z } from "zod";
import env from "./env";
import { decompressModConfig } from "./server/services/compressionService";
import { buildFeed, fetchFeedData, SourceFeedError } from "./server/services/feedService";
import { applyMods } from "./shared/modService";
import { getPublicOrigin, InvalidOriginError } from "./server/services/originService";
import { dispatchShadow } from "./server/services/shadowDispatchService";
import { getFeedFingerprint } from "./server/services/feedFingerprintService";

type RequestMetrics = {
  requestId: number;
  method: string;
  route: string;
  feedRef?: string;
  client: string;
  phase?: string;
  sourceCount?: number;
  inputItems?: number;
  outputItems?: number;
  fetchMs?: number;
  modifyMs?: number;
  buildMs?: number;
  fingerprint?: string;
  failedSources?: number;
};

const router = new Hono<{ Variables: { metrics: RequestMetrics | undefined } }>();

if (env.LOG_REQUESTS || env.SHADOW_TARGET) {
  let requestId = 0;
  let inFlightRequests = 0;
  let inFlightFeeds = 0;

  router.use(async (context, next) => {
    const startedAt = performance.now();
    const startedAtIso = new Date().toISOString();
    const { method, url } = context.req;
    const { pathname } = new URL(url);
    const feedMatch = /^\/([^/]+)\/feed$/.exec(pathname);
    const feedId = feedMatch?.[1];
    const userAgent = context.req.header("user-agent") ?? "";
    const metrics: RequestMetrics = {
      requestId: ++requestId,
      method,
      route: feedMatch ? "/:feedId/feed" : pathname.replace(/^\/[\da-f]+$/i, "/:feedId"),
      feedRef: feedId ? createHash("sha256").update(feedId).digest("hex").slice(0, 12) : undefined,
      client: /Podcasts\//i.test(userAgent)
        ? "apple-podcasts"
        : /^Bun\//.test(userAgent)
          ? "bun"
          : "other",
    };
    context.set("metrics", metrics);
    inFlightRequests++;
    if (feedMatch) inFlightFeeds++;
    console.info(
      JSON.stringify({
        event: "request.started",
        timestamp: new Date().toISOString(),
        ...metrics,
        inFlightRequests,
        inFlightFeeds,
      }),
    );

    try {
      await next();
    } finally {
      const durationMs = Math.round(performance.now() - startedAt);
      inFlightRequests--;
      if (feedMatch) inFlightFeeds--;
      console.info(
        JSON.stringify({
          event: "request.finished",
          timestamp: new Date().toISOString(),
          ...metrics,
          status: context.res.status,
          durationMs,
          rssBytes: process.memoryUsage.rss(),
          inFlightRequests,
          inFlightFeeds,
        }),
      );
      if (
        feedId &&
        metrics.sourceCount !== undefined &&
        metrics.client !== "bun" &&
        env.SHADOW_TARGET
      ) {
        try {
          dispatchShadow({
            jobId: `${process.pid}-${metrics.requestId}-${Date.now()}`,
            feedId,
            origin: getPublicOrigin(context.req.raw),
            startedAt: startedAtIso,
            client: metrics.client,
            expected: {
              status: context.res.status,
              durationMs,
              outputItems: metrics.outputItems,
              fingerprint: metrics.fingerprint,
              failedSources: metrics.failedSources,
            },
          });
        } catch {
          console.warn(
            JSON.stringify({ event: "shadow.dispatch_failed", requestId: metrics.requestId }),
          );
        }
      }
    }
  });
}

router.get("/", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));
router.get("/*", serveStatic({ root: env.UI_FOLDER_PATH }));

router.post("/api/source-feed-data", async (context) => {
  try {
    const body = (await context.req.json()) as unknown;
    const { data: urls, error } = z
      .array(z.url({ protocol: /^https?$/ }))
      .min(1)
      .safeParse(body);

    if (error) {
      return context.text("Bad Request - Invalid urls", 400);
    }

    const feedData = await fetchFeedData(urls);

    context.header("Cache-Control", "no-store");
    return context.json(feedData);
  } catch (error) {
    console.error(error);
    if (error instanceof SourceFeedError) {
      return context.json({ message: error.reason, sourceUrl: error.sourceUrl }, 422);
    }
    return context.text("Could not load source feeds", 500);
  }
});

router.get("/:feedId/feed", async (context) => {
  const metrics = context.get("metrics");
  try {
    if (metrics) metrics.phase = "decode";
    const { feedId } = context.req.param();
    const baseUrl = getPublicOrigin(context.req.raw);

    const modConfig = decompressModConfig(feedId);

    if (!modConfig) {
      return context.text("Bad Request - Invalid feed id", 400);
    }

    if (metrics) {
      metrics.sourceCount = modConfig.sources.length;
      metrics.phase = "fetch";
    }
    const fetchStartedAt = performance.now();
    const feedData = await fetchFeedData(modConfig.sources, {
      allowPartial: true,
      onPartialFailure: () => {
        if (metrics) metrics.failedSources = (metrics.failedSources ?? 0) + 1;
      },
    });
    if (metrics) {
      metrics.fetchMs = Math.round(performance.now() - fetchStartedAt);
      metrics.inputItems = feedData.rss.channel.item.length;
      metrics.phase = "modify";
    }

    const modifyStartedAt = performance.now();
    const moddedFeedData = applyMods(feedData, modConfig);
    if (metrics) {
      metrics.modifyMs = Math.round(performance.now() - modifyStartedAt);
      metrics.outputItems = moddedFeedData.rss.channel.item.length;
      metrics.phase = "build";
    }
    const buildStartedAt = performance.now();
    const feed = buildFeed(moddedFeedData, feedId, baseUrl);
    if (metrics && env.SHADOW_TARGET && metrics.client !== "bun") {
      metrics.fingerprint = getFeedFingerprint(moddedFeedData);
    }
    if (metrics) {
      metrics.buildMs = Math.round(performance.now() - buildStartedAt);
      metrics.phase = "complete";
    }

    context.header("Cache-Control", "max-age=900");
    context.header("Vary", "X-Forwarded-Host, X-Forwarded-Proto");
    context.header("Content-Type", "application/rss+xml");
    return context.body(feed);
  } catch (error) {
    console.error(error);
    if (error instanceof InvalidOriginError) return context.text(error.message, 400);
    return context.text(
      error instanceof SourceFeedError ? error.message : "Could not build this feed.",
      error instanceof SourceFeedError ? 422 : 500,
    );
  }
});

router.all("/api/*", (context) => context.text("API route not found", 404));
router.get("/*", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));

export default router;

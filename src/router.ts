import { createHash } from "node:crypto";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { maxSourceFeeds } from "./shared/schemas/sources";
import env from "./env";
import { decompressModConfig } from "./server/services/compressionService";
import { fetchFeedData, renderFeed, SourceFeedError } from "./server/services/feedService";
import { FeedProcessingError } from "./server/services/feedProcessingService";
import { SourceUnavailableError } from "./server/services/sourceFeedService";
import { CapacityError, createWorkloadLimit } from "./server/services/workloadService";
import { getPublicOrigin, InvalidOriginError } from "./server/services/originService";

type RequestMetrics = Omit<Awaited<ReturnType<typeof renderFeed>>, "feed"> & {
  sourceCount: number;
};

const router = new Hono<{
  Variables: { feedRef: string; feedMetrics: RequestMetrics };
}>();
const limitRequests = createWorkloadLimit(env.MAX_CONCURRENT_REQUESTS, env.MAX_QUEUED_REQUESTS);

router.onError((error, context) => {
  context.header("Cache-Control", "no-store");
  if (error instanceof CapacityError) {
    context.header("Retry-After", "10");
    return context.text(error.message, 503);
  }
  if (error instanceof InvalidOriginError) return context.text(error.message, 400);
  if (error instanceof SourceUnavailableError) {
    context.header("Retry-After", String(error.retryAfterSeconds));
    return context.text(error.message, 503);
  }
  if (error instanceof SourceFeedError) {
    return context.json({ message: error.reason, sourceUrl: error.sourceUrl }, 422);
  }
  if (error instanceof FeedProcessingError) return context.text(error.message, 422);
  if (error instanceof HTTPException) return error.getResponse();
  console.error("Unexpected request failure", error);
  return context.text("Could not process this request.", 500);
});

if (env.LOG_REQUESTS) {
  router.use(async (context, next) => {
    if (context.req.path !== "/api/source-feed-data" && !/^\/[^/]+\/feed$/.test(context.req.path))
      return next();
    const startedAt = performance.now();
    try {
      await next();
    } finally {
      console.info(
        JSON.stringify({
          event: "request.finished",
          timestamp: new Date().toISOString(),
          method: context.req.method,
          route: context.req.routePath,
          status: context.res.status,
          durationMs: Math.round(performance.now() - startedAt),
          feedRef: context.get("feedRef"),
          ...context.get("feedMetrics"),
          rssBytes: process.memoryUsage.rss(),
        }),
      );
    }
  });
}

router.get("/", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));
router.get("/*", serveStatic({ root: env.UI_FOLDER_PATH }));

router.use("/api/source-feed-data", bodyLimit({ maxSize: 1024 * 1024 }));

router.post("/api/source-feed-data", (context) =>
  limitRequests(async () => {
    context.header("Cache-Control", "no-store");
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.text("Bad Request - Invalid JSON", 400);
    }
    const { data: urls, error } = z
      .array(z.url({ protocol: /^https?$/ }))
      .min(1)
      .max(maxSourceFeeds)
      .safeParse(body);

    if (error) {
      return context.text(
        `Bad Request - Provide between 1 and ${maxSourceFeeds} valid source URLs`,
        400,
      );
    }

    const feedData = await fetchFeedData(urls, { origin: getPublicOrigin(context.req.raw) });

    return context.json(feedData);
  }),
);

router.get("/:feedId/feed", (context) =>
  limitRequests(async () => {
    context.header("Cache-Control", "no-store");
    const { feedId } = context.req.param();
    if (env.LOG_REQUESTS) {
      context.set("feedRef", createHash("sha256").update(feedId).digest("hex").slice(0, 12));
    }
    const baseUrl = getPublicOrigin(context.req.raw);

    const modConfig = decompressModConfig(feedId);

    if (!modConfig) {
      return context.text("Bad Request - Invalid feed id", 400);
    }

    const { feed, ...metrics } = await renderFeed(modConfig, feedId, baseUrl);
    if (env.LOG_REQUESTS) {
      context.set("feedMetrics", { ...metrics, sourceCount: modConfig.sources.length });
    }

    context.header("Cache-Control", "max-age=900");
    if (env.TRUST_PROXY) {
      context.header("Vary", "X-Forwarded-Host, X-Forwarded-Proto");
    }
    context.header("Content-Type", "application/rss+xml");
    return context.body(feed);
  }),
);

router.all("/api/*", (context) => context.text("API route not found", 404));
router.get("/*", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));

export default router;

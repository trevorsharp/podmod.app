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
import { SourceUnavailableError } from "./server/services/originCircuitService";
import { CapacityError, createWorkloadLimit } from "./server/services/workloadService";
import { getPublicOrigin, InvalidOriginError } from "./server/services/originService";
import {
  isShadowAuthorized,
  shadowJobSchema,
  submitShadowJob,
} from "./server/services/shadowService";

const router = new Hono();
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
    const startedAt = performance.now();
    const { method, url } = context.req;
    const rawPath = new URL(url).pathname;
    const pathname = /^\/[^/]+\/feed$/.test(rawPath)
      ? "/:feedId/feed"
      : rawPath.replace(/^\/[\da-f]+$/i, "/:feedId");

    console.info(`Request started ${method} ${pathname}`);

    try {
      await next();
    } finally {
      const durationMs = Math.round(performance.now() - startedAt);
      console.info(`Request finished ${method} ${pathname} ${context.res.status} ${durationMs}ms`);
    }
  });
}

router.get("/", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));
router.get("/*", serveStatic({ root: env.UI_FOLDER_PATH }));

router.post("/api/shadow", bodyLimit({ maxSize: 1024 * 1024 }), async (context) => {
  if (!isShadowAuthorized(context.req.header("authorization")))
    return context.text("Not found", 404);
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return context.text("Invalid JSON", 400);
  }
  const { data, success } = shadowJobSchema.safeParse(body);
  if (!success) return context.text("Invalid shadow job", 400);
  if (!submitShadowJob(data)) {
    context.header("Retry-After", "1");
    return context.text("Shadow queue is full", 503);
  }
  return context.body(null, 202);
});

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
    const baseUrl = getPublicOrigin(context.req.raw);

    const modConfig = decompressModConfig(feedId);

    if (!modConfig) {
      return context.text("Bad Request - Invalid feed id", 400);
    }

    const { feed } = await renderFeed(modConfig, feedId, baseUrl);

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

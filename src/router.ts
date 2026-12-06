import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import env from "./env";
import { maxSourceFeeds } from "./shared/schemas/sources";
import { decompressModConfig } from "./server/services/compressionService";
import { buildFeed, fetchFeedData, SourceFeedError } from "./server/services/feedService";
import { applyMods } from "./shared/modService";
import { getPublicOrigin, InvalidOriginError } from "./server/services/originService";

const router = new Hono();

if (env.LOG_REQUESTS) {
  router.use(async (context, next) => {
    const startedAt = performance.now();
    const { method, url } = context.req;
    const { pathname } = new URL(url);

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

router.use("/api/source-feed-data", bodyLimit({ maxSize: 1024 * 1024 }));

router.post("/api/source-feed-data", async (context) => {
  try {
    const body = (await context.req.json()) as unknown;
    const { data: urls, error } = z
      .array(z.url({ protocol: /^https?$/ }))
      .min(1)
      .max(maxSourceFeeds)
      .safeParse(body);

    if (error) {
      return context.text("Bad Request - Invalid urls", 400);
    }

    const feedData = await fetchFeedData(urls);

    context.header("Cache-Control", "no-store");
    return context.json(feedData);
  } catch (error) {
    if (error instanceof SyntaxError) return context.text("Bad Request - Invalid JSON", 400);
    console.error(error);
    if (error instanceof SourceFeedError) {
      return context.json({ message: error.reason, sourceUrl: error.sourceUrl }, 422);
    }
    return context.text("Could not load source feeds", 500);
  }
});

router.get("/:feedId/feed", async (context) => {
  try {
    const { feedId } = context.req.param();
    const baseUrl = getPublicOrigin(context.req.raw);

    const modConfig = decompressModConfig(feedId);

    if (!modConfig) {
      return context.text("Bad Request - Invalid feed id", 400);
    }

    const feedData = await fetchFeedData(modConfig.sources, { allowPartial: true });

    const moddedFeedData = applyMods(feedData, modConfig);
    const feed = buildFeed(moddedFeedData, feedId, baseUrl);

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

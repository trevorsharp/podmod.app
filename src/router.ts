import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import env from "./env";
import { decompressModConfig } from "./server/services/compressionService";
import { buildFeed, fetchFeedData, SourceFeedError } from "./server/services/feedService";
import { applyModsInProcess, ModError } from "./server/services/modProcessService";
import { getPublicOrigin, InvalidOriginError } from "./server/services/originService";
import { MAX_SOURCES_PER_FEED } from "./shared/schemas/modConfig";
import getErrorMessage from "./server/getErrorMessage";

const router = new Hono();

if (env.LOG_REQUESTS) {
  router.use(async (context, next) => {
    const startedAt = performance.now();
    await next();
    const durationMs = Math.round(performance.now() - startedAt);
    console.info(
      `${context.req.method} ${context.req.routePath} ${context.res.status} ${durationMs}ms`,
    );
  });
}

router.onError((error, context) => {
  const isApi = context.req.path.startsWith("/api/");
  context.header("Cache-Control", "no-store");
  if (error instanceof SourceFeedError) {
    return isApi
      ? context.json({ message: error.message, sourceUrl: error.sourceUrl }, 422)
      : context.text(error.message, 422);
  }

  if (error instanceof ModError) {
    return context.text(error.message, 422);
  }

  const status =
    error instanceof HTTPException ? error.status : error instanceof InvalidOriginError ? 400 : 500;
  const logMessage = `${context.req.method} ${context.req.routePath}: ${getErrorMessage(error)}`;
  if (status >= 500) console.error(logMessage);
  else console.warn(logMessage);

  const message = status >= 500 ? "Internal server error" : error.message;
  return isApi ? context.json({ message }, status) : context.text(message, status);
});

router.get("/", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));
router.get("/*", serveStatic({ root: env.UI_FOLDER_PATH }));

router.post("/api/source-feed-data", async (context) => {
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    throw new HTTPException(400, { message: "Invalid JSON body" });
  }
  const { data: urls, error } = z
    .array(z.url({ protocol: /^https?$/ }))
    .min(1)
    .max(MAX_SOURCES_PER_FEED, `Feeds may contain at most ${MAX_SOURCES_PER_FEED} sources`)
    .safeParse(body);

  if (error) {
    throw new HTTPException(400, {
      message: error.issues[0]?.message ?? "Invalid source URLs",
    });
  }

  const feedData = await fetchFeedData(urls);
  context.header("Cache-Control", "no-store");
  return context.json(feedData);
});

router.get("/:feedId/feed", async (context) => {
  const { feedId } = context.req.param();
  const baseUrl = getPublicOrigin(context.req.raw);

  const modConfig = decompressModConfig(feedId);

  if (!modConfig) {
    throw new HTTPException(400, { message: "Invalid feed id" });
  }

  const feedData = await fetchFeedData(modConfig.sources, { skipFailedSources: true });
  const moddedFeedData = await applyModsInProcess(feedData, modConfig);
  const feed = buildFeed(moddedFeedData, feedId, baseUrl);

  context.header("Cache-Control", "max-age=900");
  context.header("Vary", "X-Forwarded-Host, X-Forwarded-Proto");
  context.header("Content-Type", "application/rss+xml");
  return context.body(feed);
});

router.all("/api/*", (context) => context.json({ message: "API route not found" }, 404));
router.get("/*", serveStatic({ path: `${env.UI_FOLDER_PATH}/index.html` }));

export default router;

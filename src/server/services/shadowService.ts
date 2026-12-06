import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import env from "../../env";
import { renderFeed, SourceFeedError } from "./feedService";
import { decompressModConfig } from "./compressionService";
import { FeedProcessingError } from "./feedProcessingService";
import { SourceUnavailableError } from "./originCircuitService";
import { CapacityError, createWorkloadLimit } from "./workloadService";

const shadowJobSchema = z
  .object({
    jobId: z.string().min(1).max(100),
    feedId: z
      .string()
      .regex(/^[\da-f]+$/i)
      .max(512 * 1024),
    origin: z.url({ protocol: /^https?$/ }).refine((value) => {
      const url = new URL(value);
      return url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash;
    }),
    startedAt: z.string().max(50),
    client: z.string().max(30),
    expected: z.object({
      status: z.number().int().min(100).max(599),
      outputItems: z.number().int().nonnegative().optional(),
      fingerprint: z
        .string()
        .regex(/^[\da-f]{64}$/)
        .optional(),
      durationMs: z.number().nonnegative(),
      failedSources: z.number().int().nonnegative().optional(),
    }),
  })
  .refine(
    (job) =>
      job.expected.status !== 200 ||
      (job.expected.outputItems !== undefined && job.expected.fingerprint !== undefined),
    "Successful observations require an episode fingerprint and count",
  );

const limitShadow = createWorkloadLimit(env.SHADOW_CONCURRENCY, env.SHADOW_QUEUE_SIZE);

const isShadowAuthorized = (authorization: string | undefined) => {
  if (!env.SHADOW_RECEIVER || !env.SHADOW_TOKEN) return false;
  const expected = Buffer.from(`Bearer ${env.SHADOW_TOKEN}`);
  const actual = Buffer.from(authorization ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

const submitShadowJob = (job: z.infer<typeof shadowJobSchema>) => {
  const enqueuedAt = performance.now();
  const work = limitShadow.tryRun(async () => {
    const startedAt = performance.now();
    let status = 200;
    let result: Awaited<ReturnType<typeof renderFeed>> | undefined;
    let backoff = false;
    try {
      const config = decompressModConfig(job.feedId);
      if (!config) status = 400;
      else result = await renderFeed(config, job.feedId, new URL(job.origin).origin);
    } catch (error) {
      backoff = error instanceof SourceUnavailableError;
      status =
        error instanceof CapacityError || backoff
          ? 503
          : error instanceof SourceFeedError || error instanceof FeedProcessingError
            ? 422
            : 500;
      if (status === 500)
        console.error("Shadow processing failed", {
          name: error instanceof Error ? error.name : "unknown",
        });
    }
    const healthyMatch =
      job.expected.status === 200 &&
      status === 200 &&
      result?.outputItems === job.expected.outputItems &&
      result?.fingerprint === job.expected.fingerprint;
    const outcome = healthyMatch
      ? "match"
      : job.expected.status !== 200 && status !== 200
        ? backoff
          ? "backoff"
          : "both-failed"
        : status === 200 && job.expected.status !== 200
          ? "recovered"
          : "mismatch";
    console.info(
      JSON.stringify({
        event: "shadow.result",
        jobId: job.jobId,
        observedAt: job.startedAt,
        client: job.client,
        primaryStatus: job.expected.status,
        shadowStatus: status,
        primaryMs: job.expected.durationMs,
        shadowMs: Math.round(performance.now() - startedAt),
        queueMs: Math.round(startedAt - enqueuedAt),
        primaryItems: job.expected.outputItems,
        primaryFailedSources: job.expected.failedSources ?? 0,
        shadowItems: result?.outputItems,
        outcome,
        stats: result?.stats,
        rssBytes: process.memoryUsage.rss(),
      }),
    );
  });
  if (!work) return false;
  void work.catch((error: unknown) => {
    console.warn(
      JSON.stringify({
        event: "shadow.skipped",
        jobId: job.jobId,
        reason: error instanceof CapacityError ? "capacity" : "unexpected",
      }),
    );
  });
  return true;
};

export { shadowJobSchema, isShadowAuthorized, submitShadowJob };

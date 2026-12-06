import { z } from "zod";

const UI_FOLDER_PATH = "./static";
const booleanSchema = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");
const originSchema = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  }, "Must be an HTTP(S) origin without credentials, path, query, or fragment")
  .transform((value) => new URL(value).origin);

const settings = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_REQUESTS: booleanSchema,
    TRUST_PROXY: booleanSchema,
    MAX_CONCURRENT_REQUESTS: z.coerce.number().int().positive().default(8),
    MAX_QUEUED_REQUESTS: z.coerce.number().int().nonnegative().default(0),
    TRUSTED_SOURCE_ORIGINS: z
      .string()
      .default("[]")
      .transform((value, context) => {
        try {
          return JSON.parse(value) as unknown;
        } catch {
          context.issues.push({
            code: "custom",
            message: "Must be a JSON array of origins",
            input: value,
          });
          return z.NEVER;
        }
      })
      .pipe(z.array(originSchema)),
    SOURCE_CACHE_MAX_MB: z.coerce.number().int().positive().default(64),
    SOURCE_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
    SOURCE_CACHE_STALE_SECONDS: z.coerce.number().int().nonnegative().default(86400),
    FEED_PROCESSING_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    SHADOW_RECEIVER: booleanSchema,
    SHADOW_TOKEN: z.string().min(32).optional(),
    SHADOW_CONCURRENCY: z.coerce.number().int().positive().default(2),
    SHADOW_QUEUE_SIZE: z.coerce.number().int().nonnegative().default(32),
  })
  .parse(process.env);

export default {
  ...settings,
  UI_FOLDER_PATH,
};

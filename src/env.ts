import { z } from "zod";
import ipaddr from "ipaddr.js";

const env = z
  .object({
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    LOG_REQUESTS: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    SOURCE_FEED_CACHE_TTL_SECONDS: z.coerce.number().int().nonnegative().default(300),
    SOURCE_FEED_CACHE_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(32 * 1024 * 1024),
    SOURCE_FEED_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(128),
    SOURCE_FEED_PRIVATE_HOSTS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((hostname) => hostname.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(
        z.array(
          z
            .hostname()
            .refine(
              (hostname) => !ipaddr.isValid(hostname.replace(/\.$/, "")),
              "Must be a domain name",
            ),
        ),
      ),
  })
  .safeParse(process.env);

if (!env.success) {
  console.error(
    `Invalid environment: ${env.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ")}`,
  );
  process.exit(1);
}

export default {
  ...env.data,
  UI_FOLDER_PATH: "./static",
};

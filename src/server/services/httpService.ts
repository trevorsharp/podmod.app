import { guardedFetch, createGuardedLookup } from "guarded-fetch";
import { Agent, fetch as undiciFetch } from "undici/index.js";
import type { GuardedFetchOptions } from "guarded-fetch";
import env from "../../env";

const dispatcher = new Agent({ connect: { lookup: createGuardedLookup({ opaqueErrors: true }) } });
const trustedDispatcher = new Agent();
const trustedOrigins = new Set(env.TRUSTED_SOURCE_ORIGINS);

const fetchPublicFeed = (url: string, options: GuardedFetchOptions = {}) =>
  guardedFetch(url, {
    ...options,
    fetch: undiciFetch as unknown as typeof fetch,
    dispatcher,
  });

type FeedFetchOptions = {
  headers?: Record<string, string>;
  signal: AbortSignal;
  timeoutMs: number;
  maxRedirects: number;
};

const fetchFeedSource = async (url: string, options: FeedFetchOptions) => {
  let target = new URL(url);
  let headers = options.headers;

  for (let redirects = 0; ; redirects++) {
    options.signal.throwIfAborted();
    const response = trustedOrigins.has(target.origin)
      ? await undiciFetch(target, {
          headers,
          signal: options.signal,
          dispatcher: trustedDispatcher,
          redirect: "manual",
        })
      : await fetchPublicFeed(target.href, {
          ...options,
          headers,
          redirect: "manual",
          opaqueErrors: true,
        });

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return response as unknown as Response;
    }

    try {
      if (redirects >= options.maxRedirects) throw new Error("Too many source feed redirects");
      const location = response.headers.get("location");
      if (!location) throw new Error("Source feed redirect has no destination");
      const next = new URL(location, target);
      if (next.origin !== target.origin) headers = undefined;
      target = next;
    } finally {
      await response.body?.cancel().catch(() => undefined);
    }
  }
};

export { fetchPublicFeed, fetchFeedSource };

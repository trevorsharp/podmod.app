import { guardedFetch, createGuardedLookup } from "guarded-fetch";
import { Agent, fetch as undiciFetch } from "undici/index.js";
import type { GuardedFetchOptions } from "guarded-fetch";
import env from "../../env";
import { originCircuit } from "./originCircuitService";

const dispatcher = new Agent({ connect: { lookup: createGuardedLookup({ opaqueErrors: true }) } });
const trustedDispatcher = new Agent();
const trustedOrigins = new Set(env.TRUSTED_SOURCE_ORIGINS);

const fetchPublicFeed = async (url: string, options: GuardedFetchOptions = {}) => {
  let dnsFailed = false;
  try {
    return await guardedFetch(url, {
      ...options,
      fetch: undiciFetch as unknown as typeof fetch,
      dispatcher,
      onUrlBlocked: (event) => {
        if (event.subReason === "dns_resolution_failed") dnsFailed = true;
        options.onUrlBlocked?.(event);
      },
    });
  } catch (error) {
    if (dnsFailed) throw new TypeError("Source DNS lookup failed.", { cause: error });
    throw error;
  }
};

type FeedFetchOptions = {
  headers?: Record<string, string>;
  signal: AbortSignal;
  timeoutMs: number;
  maxRedirects: number;
};

const fetchFeedSource = async (url: string, options: FeedFetchOptions) => {
  let target = new URL(url);
  if (target.username || target.password)
    throw new Error("Source URL credentials are not supported");
  let headers = options.headers;

  for (let redirects = 0; ; redirects++) {
    options.signal.throwIfAborted();
    const response = await originCircuit.execute(
      target.href,
      async () => {
        if (trustedOrigins.has(target.origin)) {
          return (await undiciFetch(target, {
            headers,
            signal: options.signal,
            dispatcher: trustedDispatcher,
            redirect: "manual",
          })) as unknown as Response;
        }
        return fetchPublicFeed(target.href, {
          ...options,
          headers,
          redirect: "manual",
          opaqueErrors: true,
        });
      },
      options.signal,
    );

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return response;
    }

    try {
      if (redirects >= options.maxRedirects) throw new Error("Too many source feed redirects");
      const location = response.headers.get("location");
      if (!location) throw new Error("Source feed redirect has no destination");
      const next = new URL(location, target);
      if (next.username || next.password)
        throw new Error("Source URL credentials are not supported");
      if (next.origin !== target.origin) headers = undefined;
      target = next;
    } finally {
      await response.body?.cancel().catch(() => undefined);
    }
  }
};

export { fetchPublicFeed, fetchFeedSource };

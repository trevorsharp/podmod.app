import { isGuardedFetchError } from "guarded-fetch";
import { LRUCache } from "lru-cache";
import env from "../../env";
import { parseFeed } from "./xmlService";
import { CapacityError, createWorkloadLimit } from "./workloadService";
import { fetchFeedSource } from "./httpService";

const maxFeedSizeBytes = 25 * 1024 * 1024;
const feedFetchTimeoutMs = 15_000;
const limitFetches = createWorkloadLimit(8, 32);

type SourceFeed = {
  text: string;
  bytes: number;
  validatedAt: number;
  etag?: string;
  lastModified?: string;
  noStore?: boolean;
};

class SourceFeedError extends Error {
  readonly sourceUrl?: string;
  readonly allowStale: boolean;
  readonly bytesRead: number;

  constructor(
    readonly reason: string,
    {
      sourceUrl,
      allowStale = false,
      bytesRead = 0,
    }: { sourceUrl?: string; allowStale?: boolean; bytesRead?: number } = {},
  ) {
    super(reason);
    this.sourceUrl = sourceUrl;
    this.allowStale = allowStale;
    this.bytesRead = bytesRead;
  }
}

const createSourceFeedCache = ({
  fetchSource: fetchResponse = fetchFeedSource,
  now = Date.now,
  ttlMs = env.SOURCE_CACHE_TTL_SECONDS * 1000,
  staleMs = env.SOURCE_CACHE_STALE_SECONDS * 1000,
  maxSize = env.SOURCE_CACHE_MAX_MB * 1024 * 1024,
  timeoutMs = feedFetchTimeoutMs,
} = {}) => {
  const failures = new LRUCache<string, SourceFeedError>({
    max: 1000,
    maxSize: 1024 * 1024,
    sizeCalculation: (_error, url) => url.length * 2 + 512,
    ttl: 30_000,
  });

  const fetchSource = async (
    url: string,
    previous: SourceFeed | undefined,
    signal: AbortSignal,
  ): Promise<SourceFeed> => {
    signal.throwIfAborted();
    const headers: Record<string, string> = {};
    if (previous?.etag) headers["If-None-Match"] = previous.etag;
    if (previous?.lastModified) headers["If-Modified-Since"] = previous.lastModified;

    const response = await fetchResponse(url, {
      headers,
      signal,
      timeoutMs,
      maxRedirects: 10,
    });

    try {
      const noStore = /\bno-store\b/i.test(response.headers.get("cache-control") ?? "");
      if (response.status === 304 && previous) {
        return {
          ...previous,
          validatedAt: now(),
          noStore,
          etag: response.headers.get("etag") ?? previous.etag,
          lastModified: response.headers.get("last-modified") ?? previous.lastModified,
        };
      }
      if (!response.ok) {
        throw new SourceFeedError(`Source returned HTTP ${response.status}`, {
          allowStale: response.status >= 500 || response.status === 429,
        });
      }

      const source = await readFeedResponse(response, signal);
      if (!parseFeed(source.text)) {
        throw new SourceFeedError("Not a supported RSS podcast feed", { bytesRead: source.bytes });
      }

      return {
        ...source,
        validatedAt: now(),
        noStore,
        etag: response.headers.get("etag") ?? undefined,
        lastModified: response.headers.get("last-modified") ?? undefined,
      };
    } finally {
      await response.body?.cancel().catch(() => undefined);
    }
  };

  const cache = new LRUCache<string, SourceFeed>({
    max: 1000,
    maxSize,
    sizeCalculation: (source, url) =>
      Math.max(
        1,
        2 *
          (source.text.length +
            url.length +
            (source.etag?.length ?? 0) +
            (source.lastModified?.length ?? 0)),
      ),
    ttl: ttlMs,
    noDeleteOnFetchRejection: true,
    fetchMethod: async (url, previous, { signal }) => {
      const failure = failures.get(url);
      if (failure) throw failure;

      const controller = new AbortController();
      const abort = () => controller.abort(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      const timeout = setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs);
      const fetchSignal = controller.signal;
      try {
        return await limitFetches(() => fetchSource(url, previous, fetchSignal));
      } catch (error) {
        if (error instanceof CapacityError) throw error;
        const reason =
          error instanceof SourceFeedError
            ? error.reason
            : fetchSignal.aborted
              ? "Request timed out"
              : "Could not reach this source feed";
        const allowStale =
          error instanceof SourceFeedError
            ? error.allowStale
            : !isGuardedFetchError(error) || ["network_error", "timeout"].includes(error.code);
        const sourceError = new SourceFeedError(reason, {
          sourceUrl: url,
          allowStale,
          bytesRead: error instanceof SourceFeedError ? error.bytesRead : 0,
        });
        failures.set(url, sourceError);
        console.warn("Source feed request failed", {
          code: isGuardedFetchError(error) ? error.code : "source_error",
          reason,
        });
        throw sourceError;
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        controller.abort();
      }
    },
  });

  const load = async (url: string, { allowStale = false } = {}) => {
    try {
      const source = await cache.fetch(url);
      if (!source) throw new SourceFeedError("Could not load source feed", { sourceUrl: url });
      if (source.noStore && cache.peek(url) === source) cache.delete(url);
      return source;
    } catch (error) {
      const previous = cache.peek(url, { allowStale: true });
      if (
        allowStale &&
        previous &&
        now() - previous.validatedAt <= ttlMs + staleMs &&
        (error instanceof CapacityError || (error instanceof SourceFeedError && error.allowStale))
      ) {
        return previous;
      }
      throw error;
    }
  };

  return { load };
};

const readFeedResponse = async (response: Response, signal: AbortSignal) => {
  const contentLength = Number(response.headers.get("content-length"));
  if (contentLength > maxFeedSizeBytes) {
    throw new SourceFeedError(`Feed is larger than ${maxFeedSizeBytes} bytes`);
  }

  if (!response.body) return { text: "", bytes: 0 };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  let complete = false;
  const abort = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", abort, { once: true });

  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        complete = true;
        break;
      }

      bytes += value.byteLength;
      if (bytes > maxFeedSizeBytes) {
        throw new SourceFeedError(`Feed exceeded ${maxFeedSizeBytes} bytes`);
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return { text: chunks.join(""), bytes };
  } catch (error) {
    const reason =
      error instanceof SourceFeedError
        ? error.reason
        : signal.aborted
          ? "Request timed out"
          : "Could not read this source feed";
    throw new SourceFeedError(reason, {
      allowStale: !(error instanceof SourceFeedError),
      bytesRead: bytes,
    });
  } finally {
    signal.removeEventListener("abort", abort);
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
};

const sourceFeedCache = createSourceFeedCache();

export { createSourceFeedCache, sourceFeedCache, SourceFeedError };

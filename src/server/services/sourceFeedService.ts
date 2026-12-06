import { isGuardedFetchError } from "guarded-fetch";
import { LRUCache } from "lru-cache";
import env from "../../env";
import { parseFeed } from "./xmlService";
import { CapacityError, createWorkloadLimit, waitForWork } from "./workloadService";
import { fetchFeedSource } from "./httpService";
import { SourceTimeoutError, SourceUnavailableError } from "./sourceErrors";
import type { FeedData } from "@shared/types/FeedData";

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

type LoadedSourceFeed = SourceFeed & { parsed?: FeedData };
type SourceLoadOptions = {
  allowStale?: boolean;
  signal?: AbortSignal;
  onBytes?: (bytes: number) => void;
  onStatus?: (status: "hit" | "miss" | "stale") => void;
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
  const failures = new LRUCache<
    string,
    { error: SourceFeedError; attempts: number; retryAt: number }
  >({
    max: 1000,
    maxSize: 1024 * 1024,
    sizeCalculation: (_error, url) => url.length * 2 + 512,
    ttl: 60 * 60 * 1000,
  });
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
  });

  const parseSource = (source: SourceFeed, url: string): LoadedSourceFeed => {
    const parsed = parseFeed(source.text);
    if (!parsed)
      throw new SourceFeedError("Not a supported RSS podcast feed", {
        sourceUrl: url,
        bytesRead: source.bytes,
      });
    return { ...source, parsed };
  };

  const fetchSource = async (
    url: string,
    previous: SourceFeed | undefined,
    options: SourceLoadOptions,
  ) => {
    options.signal?.throwIfAborted();
    const failure = failures.get(url);
    if (failure && failure.retryAt > now()) {
      throw new SourceUnavailableError(
        url,
        Math.max(1, Math.ceil((failure.retryAt - now()) / 1000)),
        failure.error.allowStale,
      );
    }

    const controller = new AbortController();
    const abort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new SourceTimeoutError()), timeoutMs);
    try {
      const headers: Record<string, string> = {};
      if (previous?.etag) headers["If-None-Match"] = previous.etag;
      if (previous?.lastModified) headers["If-Modified-Since"] = previous.lastModified;
      const response = await fetchResponse(url, {
        headers,
        signal: controller.signal,
        timeoutMs,
        maxRedirects: 10,
      });
      try {
        const noStore = /\bno-store\b/i.test(response.headers.get("cache-control") ?? "");
        let source: SourceFeed;
        if (response.status === 304 && previous) {
          options.onBytes?.(previous.bytes);
          source = {
            ...previous,
            validatedAt: now(),
            noStore,
            etag: response.headers.get("etag") ?? previous.etag,
            lastModified: response.headers.get("last-modified") ?? previous.lastModified,
          };
        } else {
          if (!response.ok)
            throw new SourceFeedError(`Source returned HTTP ${response.status}`, {
              allowStale: response.status >= 500 || response.status === 429,
            });
          const body = await readFeedResponse(response, controller.signal, options.onBytes);
          source = {
            ...body,
            validatedAt: now(),
            noStore,
            etag: response.headers.get("etag") ?? undefined,
            lastModified: response.headers.get("last-modified") ?? undefined,
          };
        }
        controller.signal.throwIfAborted();
        const loaded = parseSource(source, url);
        if (noStore) cache.delete(url);
        else if (response.status !== 304 || cache.peek(url, { allowStale: true }) === previous)
          cache.set(url, source);
        failures.delete(url);
        options.onStatus?.("miss");
        return loaded;
      } finally {
        await response.body?.cancel().catch(() => undefined);
      }
    } catch (error) {
      if (options.signal?.aborted) throw options.signal.reason;
      if (error instanceof CapacityError || error instanceof SourceUnavailableError) throw error;
      const reason =
        error instanceof SourceFeedError
          ? error.reason
          : controller.signal.aborted
            ? "Request timed out"
            : "Could not reach this source feed";
      const sourceError = new SourceFeedError(reason, {
        sourceUrl: url,
        allowStale:
          error instanceof SourceFeedError
            ? error.allowStale
            : !isGuardedFetchError(error) || ["network_error", "timeout"].includes(error.code),
        bytesRead: error instanceof SourceFeedError ? error.bytesRead : 0,
      });
      const attempts = Math.min((failures.get(url)?.attempts ?? 0) + 1, 10);
      failures.set(url, {
        error: sourceError,
        attempts,
        retryAt: now() + Math.min(30_000 * 2 ** (attempts - 1), 300_000),
      });
      console.warn("Source feed request failed", {
        code: isGuardedFetchError(error) ? error.code : "source_error",
        reason,
      });
      throw sourceError;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
      controller.abort();
    }
  };

  const load = async (url: string, options: SourceLoadOptions = {}): Promise<LoadedSourceFeed> => {
    options.signal?.throwIfAborted();
    const previous = cache.get(url, { allowStale: true, noDeleteOnStaleGet: true });
    if (previous && cache.getRemainingTTL(url) > 0) {
      options.onBytes?.(previous.bytes);
      options.onStatus?.("hit");
      return parseSource(previous, url);
    }
    try {
      const work = limitFetches(() => fetchSource(url, previous, options));
      return await (options.signal ? waitForWork(work, options.signal) : work);
    } catch (error) {
      if (options.signal?.aborted) throw options.signal.reason;
      if (
        options.allowStale &&
        previous &&
        now() - previous.validatedAt <= ttlMs + staleMs &&
        (error instanceof CapacityError ||
          ((error instanceof SourceFeedError || error instanceof SourceUnavailableError) &&
            error.allowStale))
      ) {
        options.onBytes?.(previous.bytes);
        options.onStatus?.("stale");
        return parseSource(previous, url);
      }
      throw error;
    }
  };

  return { load };
};

const readFeedResponse = async (
  response: Response,
  signal: AbortSignal,
  onBytes?: (bytes: number) => void,
) => {
  if (Number(response.headers.get("content-length")) > maxFeedSizeBytes) {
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
      onBytes?.(value.byteLength);
      if (bytes > maxFeedSizeBytes)
        throw new SourceFeedError(`Feed exceeded ${maxFeedSizeBytes} bytes`);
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
export type { LoadedSourceFeed };

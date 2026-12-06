import { LRUCache } from "lru-cache";
import type { FeedData } from "@shared/types/FeedData";

type SourceFeedLoader = () => Promise<FeedData>;
type SourceFeedCacheOptions = {
  ttlSeconds: number;
  maxBytes: number;
  maxEntries: number;
};

const createSourceFeedCache = ({ ttlSeconds, maxBytes, maxEntries }: SourceFeedCacheOptions) => {
  const cache = new LRUCache<string, string | Error, SourceFeedLoader>({
    max: maxEntries,
    maxSize: maxBytes,
    ttl: Math.ceil(ttlSeconds * 1000),
    sizeCalculation: (value, key) => {
      const text = typeof value === "string" ? value : value.message;
      return (text.length + key.length) * 2;
    },
    fetchMethod: async (_key, _previous, { context: loader }) => {
      try {
        return JSON.stringify(await loader());
      } catch (error) {
        return error instanceof Error ? error : new Error("Could not load source feed");
      }
    },
    ignoreFetchAbort: true,
  });

  const get = async (key: string, loader: SourceFeedLoader): Promise<FeedData> => {
    if (ttlSeconds === 0) return loader();
    const result = await cache.forceFetch(key, { context: loader });
    if (result instanceof Error) throw result;
    return JSON.parse(result) as FeedData;
  };

  return { get };
};

export { createSourceFeedCache };

import { Worker } from "node:worker_threads";
import env from "../../env";
import { createWorkloadLimit, waitForSharedWork } from "./workloadService";
import type { FeedJob, FeedResult, ProcessedFeed } from "../workers/feedWorker";

const limitProcessing = createWorkloadLimit(2, 32);
const idleWorkers: Worker[] = [];

class FeedProcessingError extends Error {}

const createWorker = () => {
  const worker = new Worker(new URL("../workers/feedWorker.ts", import.meta.url));
  const removeIdleWorker = () => {
    const index = idleWorkers.indexOf(worker);
    if (index !== -1) idleWorkers.splice(index, 1);
  };
  worker.on("error", removeIdleWorker);
  worker.on("exit", removeIdleWorker);
  return worker;
};

const processFeedDetailed = (job: FeedJob, signal?: AbortSignal) => {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const work = limitProcessing(() => {
    signal?.throwIfAborted();
    return new Promise<ProcessedFeed>((resolve, reject) => {
      const worker = idleWorkers.pop() ?? createWorker();
      worker.ref();
      let finished = false;
      const finish = (result: ProcessedFeed | FeedProcessingError) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        worker.removeListener("message", message);
        worker.removeListener("error", error);
        worker.removeListener("exit", exit);
        if (result instanceof FeedProcessingError) {
          void worker.terminate().then(
            () => reject(result),
            () => reject(result),
          );
        } else {
          worker.unref();
          idleWorkers.push(worker);
          resolve(result);
        }
      };
      const message = (result: FeedResult) =>
        finish("feed" in result ? result : new FeedProcessingError(result.error));
      const error = () => finish(new FeedProcessingError("Could not process this feed."));
      const exit = () => finish(new FeedProcessingError("Feed processing stopped unexpectedly."));
      const abort = () => finish(new FeedProcessingError("Feed processing cancelled."));
      const timeout = setTimeout(
        () => finish(new FeedProcessingError("Feed processing timed out.")),
        env.FEED_PROCESSING_TIMEOUT_MS,
      );
      worker.once("message", message);
      worker.once("error", error);
      worker.once("exit", exit);
      signal?.addEventListener("abort", abort, { once: true });
      worker.postMessage(job);
    });
  });
  return signal ? waitForSharedWork(work, signal) : work;
};

const processFeed = async (job: FeedJob, signal?: AbortSignal) =>
  (await processFeedDetailed(job, signal)).feed;

export { processFeed, processFeedDetailed, FeedProcessingError };

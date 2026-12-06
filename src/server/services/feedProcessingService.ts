import { Worker } from "node:worker_threads";
import env from "../../env";
import { createWorkloadLimit } from "./workloadService";
import type { FeedJob, FeedResult } from "../workers/feedWorker";

const limitProcessing = createWorkloadLimit(2, 8);

class FeedProcessingError extends Error {}

const processFeed = (job: FeedJob) =>
  limitProcessing(
    () =>
      new Promise<string>((resolve, reject) => {
        const worker = new Worker(new URL("../workers/feedWorker.ts", import.meta.url));
        let finished = false;
        const finish = (result: string | FeedProcessingError) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          void worker.terminate().then(
            () => {
              if (result instanceof FeedProcessingError) reject(result);
              else resolve(result);
            },
            () => reject(new FeedProcessingError("Could not stop feed processing.")),
          );
        };
        const timeout = setTimeout(
          () => finish(new FeedProcessingError("Feed processing timed out.")),
          env.FEED_PROCESSING_TIMEOUT_MS,
        );

        worker.once("message", (result: FeedResult) => {
          finish("feed" in result ? result.feed : new FeedProcessingError(result.error));
        });
        worker.once("error", () => {
          finish(new FeedProcessingError("Could not process this feed."));
        });
        worker.once("exit", () => {
          finish(new FeedProcessingError("Feed processing stopped unexpectedly."));
        });
        worker.postMessage(job);
      }),
  );

export { processFeed, FeedProcessingError };

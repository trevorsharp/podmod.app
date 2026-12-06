import pLimit from "p-limit";

class CapacityError extends Error {
  constructor() {
    super("Server is busy. Please try again shortly.");
  }
}

const createWorkloadLimit = (concurrency: number, maxQueued: number) => {
  const limit = pLimit(concurrency);

  const tryRun = <T>(operation: () => Promise<T>): Promise<T> | undefined => {
    if (limit.activeCount + limit.pendingCount >= concurrency + maxQueued) {
      return undefined;
    }
    return limit(operation);
  };
  const run = <T>(operation: () => Promise<T>): Promise<T> =>
    tryRun(operation) ?? Promise.reject(new CapacityError());
  return Object.assign(run, { tryRun });
};

const waitForWork = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> => {
  if (signal.aborted) {
    void work.catch(() => undefined);
    return Promise.reject(signal.reason);
  }

  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
};

export { CapacityError, createWorkloadLimit, waitForWork };

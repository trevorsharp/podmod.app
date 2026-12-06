import {
  BrokenCircuitError,
  CircuitState,
  ConsecutiveBreaker,
  DelegateBackoff,
  circuitBreaker,
  handleType,
} from "cockatiel";
import { isGuardedFetchError } from "guarded-fetch";
import { LRUCache } from "lru-cache";

class SourceUnavailableError extends Error {
  constructor(
    readonly sourceUrl: string,
    readonly retryAfterSeconds: number,
    readonly allowStale = true,
    readonly scope: "source" | "origin" = "origin",
  ) {
    super("Source temporarily unavailable. Please try again later.");
  }
}

class OriginConnectionError extends Error {
  constructor(cause: unknown) {
    super("Could not connect to source host.", { cause });
  }
}

const createOriginCircuit = ({
  threshold = 3,
  initialDelayMs = 30_000,
  maxDelayMs = 300_000,
} = {}) => {
  const circuits = new LRUCache<
    string,
    { policy: ReturnType<typeof circuitBreaker>; retryAt: number }
  >({
    max: 1000,
    maxSize: 1024 * 1024,
    sizeCalculation: (_entry, origin) => origin.length * 2 + 512,
    ttl: 60 * 60 * 1000,
  });

  const execute = async <T>(url: string, operation: () => Promise<T>, signal: AbortSignal) => {
    signal.throwIfAborted();
    const origin = new URL(url).origin;
    let entry = circuits.get(origin);
    if (!entry) {
      const state = { retryAt: 0 };
      const policy = circuitBreaker(handleType(OriginConnectionError), {
        breaker: new ConsecutiveBreaker(threshold),
        halfOpenAfter: new DelegateBackoff(({ attempt }) => {
          const delay = Math.min(initialDelayMs * 2 ** Math.min(attempt - 1, 10), maxDelayMs);
          state.retryAt = Date.now() + delay;
          return delay;
        }),
      });
      policy.onStateChange((value) =>
        console.info(
          JSON.stringify({ event: "source.circuit", origin, state: CircuitState[value] }),
        ),
      );
      entry = {
        policy,
        get retryAt() {
          return state.retryAt;
        },
      };
      circuits.set(origin, entry);
    }
    const circuit = entry;
    if (circuit.policy.state === CircuitState.HalfOpen) {
      throw new SourceUnavailableError(url, 1);
    }
    try {
      return await circuit.policy.execute(async () => {
        try {
          return await operation();
        } catch (error) {
          const cancelled = signal.aborted && signal.reason?.message !== "Request timed out";
          const connectionFailure = isGuardedFetchError(error)
            ? ["network_error", "timeout"].includes(error.code)
            : error instanceof TypeError || signal.aborted;
          if (!cancelled && connectionFailure) throw new OriginConnectionError(error);
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof BrokenCircuitError) {
        throw new SourceUnavailableError(
          url,
          Math.max(1, Math.ceil((circuit.retryAt - Date.now()) / 1000)),
        );
      }
      throw error;
    }
  };

  return { execute };
};

const originCircuit = createOriginCircuit();

export { createOriginCircuit, originCircuit, SourceUnavailableError };

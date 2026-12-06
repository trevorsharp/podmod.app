import env from "../../env";

type ShadowObservation = {
  jobId: string;
  feedId: string;
  origin: string;
  startedAt: string;
  client: string;
  expected: {
    status: number;
    durationMs: number;
    outputItems?: number;
    fingerprint?: string;
    failedSources?: number;
  };
};

let inFlight = 0;

const dispatchShadow = (observation: ShadowObservation) => {
  if (!env.SHADOW_TARGET) return;
  if (inFlight >= 16) {
    console.warn(JSON.stringify({ event: "shadow.dispatch_skipped", jobId: observation.jobId }));
    return;
  }
  inFlight++;
  void fetch(new URL("/api/shadow", env.SHADOW_TARGET), {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: `Bearer ${env.SHADOW_TOKEN}` },
    body: JSON.stringify(observation),
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  })
    .then(async (response) => {
      await response.body?.cancel().catch(() => undefined);
      if (response.status !== 202) {
        console.warn(
          JSON.stringify({
            event: "shadow.dispatch_failed",
            jobId: observation.jobId,
            status: response.status,
          }),
        );
      }
    })
    .catch(() => {
      console.warn(JSON.stringify({ event: "shadow.dispatch_failed", jobId: observation.jobId }));
    })
    .finally(() => {
      inFlight--;
    });
};

export { dispatchShadow };

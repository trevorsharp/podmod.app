class SourceUnavailableError extends Error {
  readonly scope = "source";

  constructor(
    readonly sourceUrl: string,
    readonly retryAfterSeconds: number,
    readonly allowStale = true,
  ) {
    super("Source temporarily unavailable. Please try again later.");
  }
}

class SourceTimeoutError extends Error {
  constructor() {
    super("Request timed out");
  }
}

export { SourceUnavailableError, SourceTimeoutError };

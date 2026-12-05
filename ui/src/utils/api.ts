import z from "zod";

class ApiError extends Error {
  constructor(
    message: string,
    readonly sourceUrl?: string,
  ) {
    super(message);
  }
}

const errorSchema = z.object({ message: z.string(), sourceUrl: z.string().optional() });

const request = async (path: string, options?: RequestInit) => {
  const response = await fetch(path, options);
  if (!response.ok) {
    const message = await response.text();
    if (response.headers.get("Content-Type")?.includes("application/json")) {
      const result = errorSchema.safeParse(JSON.parse(message));
      if (result.success) throw new ApiError(result.data.message, result.data.sourceUrl);
    }
    throw new ApiError(message || `Request failed (${response.status})`);
  }
  return response;
};

const postOptions = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

export { request, postOptions, ApiError };

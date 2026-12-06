import env from "../../env";

class InvalidOriginError extends Error {}

const parseOrigin = (value: string) => {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    return url.origin;
  } catch {
    throw new InvalidOriginError("Invalid public origin");
  }
};

const getPublicOrigin = (request: Request) => {
  const url = new URL(request.url);
  const forwardedHost = env.TRUST_PROXY ? request.headers.get("x-forwarded-host") : null;
  const forwardedProtocol = env.TRUST_PROXY ? request.headers.get("x-forwarded-proto") : null;
  const host = forwardedHost?.split(",")[0]?.trim() || request.headers.get("host") || url.host;
  const protocol = forwardedProtocol?.split(",")[0]?.trim() || url.protocol.slice(0, -1);

  if (!host || /[/\\?#@\s,]/.test(host) || !["http", "https"].includes(protocol)) {
    throw new InvalidOriginError("Invalid request host or protocol");
  }

  return parseOrigin(`${protocol}://${host}`);
};

export { getPublicOrigin, InvalidOriginError };

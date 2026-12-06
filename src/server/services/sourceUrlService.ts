import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import ipaddr from "ipaddr.js";
import env from "../../env";

const privateFeedHosts = new Set(env.SOURCE_FEED_PRIVATE_HOSTS);
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const metadataAddresses = new Set(["100.100.100.200", "168.63.129.16", "fd00:ec2::254"]);
const maxFeedSizeBytes = 10 * 1024 * 1024;

const validateSourceUrl = (url: URL) => {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new Error("Source feeds must use HTTP or HTTPS on standard ports without credentials");
  }
};

const isAllowedSourceAddress = (url: URL, address: string) => {
  const parsed = ipaddr.process(address);
  if (metadataAddresses.has(parsed.toString())) return false;
  return (
    (parsed.range() === "unicast" &&
      (parsed.kind() === "ipv4" || parsed.match(ipaddr.parseCIDR("2000::/3")))) ||
    (url.protocol === "https:" &&
      privateFeedHosts.has(url.hostname) &&
      ["private", "carrierGradeNat", "uniqueLocal"].includes(parsed.range()))
  );
};

const resolveSourceAddresses = (hostname: string, signal: AbortSignal) =>
  new Promise<LookupAddress[]>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    lookup(hostname, { all: true })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });

const requestSource = async (url: URL, signal: AbortSignal): Promise<IncomingMessage> => {
  validateSourceUrl(url);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = ipaddr.isValid(hostname)
    ? [{ address: hostname, family: ipaddr.parse(hostname).kind() === "ipv4" ? 4 : 6 }]
    : await resolveSourceAddresses(hostname, signal);
  signal.throwIfAborted();
  if (!addresses.length || addresses.some(({ address }) => !isAllowedSourceAddress(url, address))) {
    throw new Error("Source feed destination is not allowed");
  }
  const destination = addresses[0];
  if (!destination) {
    throw new Error("Could not resolve source feed destination");
  }

  const options = {
    agent: false as const,
    signal,
    autoSelectFamily: true,
    lookup: ((_hostname, options, callback) => {
      if (options.all) callback(null, addresses);
      else callback(null, destination.address, destination.family);
    }) satisfies LookupFunction,
    headers: { "Accept-Encoding": "gzip, deflate, br" },
  };

  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, options, resolve);
    request.on("error", reject);
    request.end();
  });
};

const readSourceFeed = async (response: IncomingMessage, signal: AbortSignal) => {
  const encoding = response.headers["content-encoding"]?.toLowerCase();
  const decoder =
    encoding === "gzip"
      ? createGunzip()
      : encoding === "deflate"
        ? createInflate()
        : encoding === "br"
          ? createBrotliDecompress()
          : undefined;
  try {
    const status = response.statusCode ?? 502;
    if (status < 200 || status >= 300) {
      throw new Error(`Source returned HTTP ${status}`);
    }
    if (Number(response.headers["content-length"]) > maxFeedSizeBytes) {
      throw new Error(`Source feed is larger than ${maxFeedSizeBytes} bytes`);
    }
    if (decoder) pipeline(response, decoder, () => undefined);
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of (decoder ?? response) as AsyncIterable<Buffer>) {
      signal.throwIfAborted();
      bytes += chunk.length;
      if (bytes > maxFeedSizeBytes) {
        throw new Error(`Source feed exceeded ${maxFeedSizeBytes} bytes`);
      }
      chunks.push(chunk);
    }
    signal.throwIfAborted();
    return Buffer.concat(chunks, bytes).toString("utf8");
  } finally {
    response.destroy();
    decoder?.destroy();
  }
};

const fetchSourceFeedText = async (sourceUrl: string, signal: AbortSignal) => {
  let url = new URL(sourceUrl);
  for (let redirects = 0; redirects <= 5; redirects++) {
    signal.throwIfAborted();
    const response = await requestSource(url, signal);
    const location = response.headers.location;
    if (!redirectStatuses.has(response.statusCode ?? 0) || !location) {
      return readSourceFeed(response, signal);
    }
    response.destroy();
    url = new URL(location, url);
  }
  throw new Error("Source feed redirected too many times");
};

export { fetchSourceFeedText, isAllowedSourceAddress, validateSourceUrl };

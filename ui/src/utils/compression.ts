import type { BrotliWasmType } from "brotli-wasm";
import type { ModConfig } from "@shared/types/ModConfig";
import modConfigSchema from "@shared/schemas/modConfig";

const maxCompressedConfigBytes = 256 * 1024;
const maxDecompressedConfigBytes = 1024 * 1024;
let codecPromise: Promise<BrotliWasmType> | undefined;

const loadCodec = () => {
  codecPromise ??= import("brotli-wasm").then((module) => module.default);
  return codecPromise;
};

const compressModConfig = (codec: BrotliWasmType, modConfig: ModConfig) => {
  const bytes = new TextEncoder().encode(JSON.stringify(modConfig));
  const compressed = codec.compress(bytes, { quality: 9 });
  return Array.from(compressed, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const decompressModConfig = async (feedId: string): Promise<ModConfig> => {
  if (
    feedId.length > maxCompressedConfigBytes * 2 ||
    feedId.length % 2 !== 0 ||
    !/^[\da-f]+$/i.test(feedId)
  ) {
    throw new Error("Invalid feed id");
  }

  const codec = await loadCodec();
  const bytes = new Uint8Array(feedId.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = parseInt(feedId.slice(index * 2, index * 2 + 2), 16);
  }

  const stream = new codec.DecompressStream();
  try {
    const result = stream.decompress(bytes, maxDecompressedConfigBytes + 1);
    try {
      const decompressed = result.buf;
      if (
        result.code !== codec.BrotliStreamResultCode.ResultSuccess ||
        decompressed.byteLength > maxDecompressedConfigBytes
      ) {
        throw new Error("Invalid or oversized feed config");
      }
      const config = modConfigSchema.safeParse(JSON.parse(new TextDecoder().decode(decompressed)));
      if (!config.success) throw new Error("Invalid feed config");
      return config.data;
    } finally {
      result.free();
    }
  } finally {
    stream.free();
  }
};

export { loadCodec, compressModConfig, decompressModConfig };

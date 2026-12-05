import type { BrotliWasmType } from "brotli-wasm";
import type { ModConfig } from "@shared/types/ModConfig";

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

export { loadCodec, compressModConfig };

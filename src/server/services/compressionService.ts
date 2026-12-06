import { brotliDecompressSync } from "node:zlib";
import modConfigSchema from "@shared/schemas/modConfig";
import type { ModConfig } from "@shared/types/ModConfig";

const maxCompressedConfigBytes = 256 * 1024;
const maxDecompressedConfigBytes = 1024 * 1024;

const decompressModConfig = (compressedText: string): ModConfig | undefined => {
  try {
    if (compressedText.length % 2 !== 0 || !/^[\da-f]+$/i.test(compressedText)) {
      return undefined;
    }

    const compressedData = Buffer.from(compressedText, "hex");
    if (compressedData.byteLength > maxCompressedConfigBytes) {
      return undefined;
    }

    const decompressedData = brotliDecompressSync(compressedData, {
      maxOutputLength: maxDecompressedConfigBytes,
    });
    if (decompressedData.byteLength > maxDecompressedConfigBytes) {
      return undefined;
    }

    const decompressedText = decompressedData.toString();

    const modConfig = JSON.parse(decompressedText) as unknown;

    return modConfigSchema.parse(modConfig);
  } catch {
    return undefined;
  }
};

export { decompressModConfig };

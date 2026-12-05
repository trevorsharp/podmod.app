import { useEffect, useMemo, useState } from "react";
import { compressModConfig, loadCodec } from "./compression";
import type { BrotliWasmType } from "brotli-wasm";
import type { ModConfig } from "@shared/types/ModConfig";

const useFeedId = (modConfig: ModConfig | undefined) => {
  const [codec, setCodec] = useState<BrotliWasmType>();
  const [error, setError] = useState<string>();
  const configKey = JSON.stringify(modConfig);

  useEffect(() => {
    let active = true;
    loadCodec()
      .then((codec) => {
        if (active) setCodec(codec);
      })
      .catch(() => {
        if (active) setError("Could not load link generation. Reload to try again.");
      });
    return () => {
      active = false;
    };
  }, []);

  return useMemo(() => {
    if (!codec || !configKey) return { error };
    try {
      return { feedId: compressModConfig(codec, JSON.parse(configKey)) };
    } catch {
      return { error: "Could not generate a feed link for these settings." };
    }
  }, [codec, configKey, error]);
};

export default useFeedId;

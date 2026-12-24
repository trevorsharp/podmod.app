import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

const scriptPath = Bun.fileURLToPath(new URL("../processes/applyMods.ts", import.meta.url));
const modTimeoutMs = 10_000;

class ModError extends Error {}

const applyModsInProcess = async (feed: FeedData, modConfig: ModConfig) => {
  const childProcess = Bun.spawn([process.execPath, scriptPath], {
    stdin: new Blob([JSON.stringify({ feed, modConfig })]),
    stdout: "pipe",
    stderr: "ignore",
    timeout: modTimeoutMs,
    killSignal: "SIGKILL",
  });
  const output = await new Response(childProcess.stdout).text();
  const exitCode = await childProcess.exited;

  if (childProcess.signalCode) {
    throw new ModError("Mods took too long to apply");
  }

  if (exitCode !== 0) {
    throw new ModError("Could not apply mods");
  }

  return JSON.parse(output) as FeedData;
};

export { applyModsInProcess, ModError };

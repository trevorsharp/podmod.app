const UI_FOLDER_PATH = "./static";
const PORT = Number(process.env.PORT ?? 3000);
const LOG_REQUESTS = process.env.LOG_REQUESTS === "true";
const SHADOW_TARGET = process.env.SHADOW_TARGET;
const SHADOW_TOKEN = process.env.SHADOW_TOKEN;
if (SHADOW_TARGET) {
  const target = new URL(SHADOW_TARGET);
  if (
    !["http:", "https:"].includes(target.protocol) ||
    target.pathname !== "/" ||
    target.search ||
    target.hash ||
    target.username ||
    target.password
  ) {
    throw new Error("SHADOW_TARGET must be an HTTP(S) origin");
  }
  if (!SHADOW_TOKEN || SHADOW_TOKEN.length < 32)
    throw new Error("Shadow mirroring requires SHADOW_TOKEN");
}

export default {
  LOG_REQUESTS,
  PORT,
  SHADOW_TARGET,
  SHADOW_TOKEN,
  UI_FOLDER_PATH,
};

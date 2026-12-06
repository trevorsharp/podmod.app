import router from "./router";
import env from "./env";

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception", error);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection", reason);
});

Bun.serve({
  port: env.PORT,
  fetch: router.fetch,
  idleTimeout: 120,
  maxRequestBodySize: 1024 * 1024,
});

console.log(`podmod.app API is running on port ${env.PORT}`);

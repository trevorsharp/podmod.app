import router from "./router";
import env from "./env";
import getErrorMessage from "./server/getErrorMessage";

process.on("uncaughtException", (error) => {
  console.error(`Uncaught exception: ${getErrorMessage(error)}`);
});

process.on("unhandledRejection", (reason) => {
  console.error(`Unhandled rejection: ${getErrorMessage(reason)}`);
});

Bun.serve({
  port: env.PORT,
  fetch: router.fetch,
  idleTimeout: 120,
  maxRequestBodySize: 1024 * 1024,
  error: (error) => {
    console.error(`Could not handle request: ${getErrorMessage(error)}`);
    return new Response("Internal server error", { status: 500 });
  },
});

console.log(`podmod.app API is running on port ${env.PORT}`);

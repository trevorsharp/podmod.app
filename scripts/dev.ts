const children = [
  Bun.spawn(["bun", "--watch", "run", "src/index.ts"], {
    env: { ...process.env, PORT: "3001" },
    stdout: "inherit",
    stderr: "inherit",
  }),
  Bun.spawn(["bun", "run", "--cwd", "ui", "dev"], {
    stdout: "inherit",
    stderr: "inherit",
  }),
];

const stop = () => {
  children.forEach((child) => child.kill());
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const exitCode = await Promise.race(children.map((child) => child.exited));
stop();
process.exit(exitCode);

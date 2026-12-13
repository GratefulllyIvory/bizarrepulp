import { spawn } from "node:child_process";

process.env.CARDANO_NETWORK ||= "preprod";

const child = spawn("npx", ["next", "dev", "--port", "3000"], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

child.on("exit", (code) => process.exit(code ?? 0));

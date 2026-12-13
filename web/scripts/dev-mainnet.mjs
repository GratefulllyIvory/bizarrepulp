import { spawn } from "node:child_process";

process.env.CARDANO_NETWORK = "mainnet";
delete process.env.BLOCKFROST_PROJECT_ID;
delete process.env.KOIOS_TOKEN;
process.env.COGNITO_USER_POOL_ID = "";
process.env.COGNITO_CLIENT_ID = "";
process.env.PULP_PIN_BUCKET = "";

const child = spawn("npx", ["next", "dev", "--port", "3000"], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

child.on("exit", (code) => process.exit(code ?? 0));

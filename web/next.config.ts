import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
  serverExternalPackages: ["bizarrepulp-off-chain", "@meshsdk/core", "@meshsdk/core-cst", "@aws-sdk/client-s3"],
};

export default nextConfig;

import { mkdirSync } from "node:fs";
import path from "node:path";

/** Local desk files stay in the Windows data folder. A public host uses PULP_DATA_DIR. */
export function pulpDataDir(): string {
  const fromEnv = process.env.PULP_DATA_DIR?.trim();
  if (fromEnv) return fromEnv;
  if (process.platform === "win32") return "C:\\Users\\djbb1\\djbb";
  const home = process.env.HOME?.trim() || "/tmp";
  return path.join(home, "bizarrepulp-data");
}

export function pulpDataFile(name: string): string {
  const dir = pulpDataDir();
  mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

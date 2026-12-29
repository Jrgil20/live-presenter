import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { readEnv } from "../env.js";

export const DEFAULT_LANE_B_HOST = "127.0.0.1";
export const DEFAULT_LANE_B_PORT = 8787;

export interface LaneBServerConfig {
  readonly host: string;
  readonly port: number;
  readonly manifestPath: string;
}

/**
 * Resolves the listen address and manifest from the environment. An unset or
 * blank `LANE_B_HOST` always means loopback: the server has no login.
 */
export function resolveLaneBServerConfig(
  env: NodeJS.ProcessEnv = process.env
): LaneBServerConfig {
  const manifestPath = readEnv(env, "MANIFEST_PATH");
  return {
    host: readEnv(env, "LANE_B_HOST") ?? DEFAULT_LANE_B_HOST,
    port: Number(readEnv(env, "LANE_B_PORT") ?? DEFAULT_LANE_B_PORT),
    manifestPath:
      manifestPath === undefined
        ? fileURLToPath(new URL("../../../../examples/manifest.example.json", import.meta.url))
        : resolve(manifestPath)
  };
}

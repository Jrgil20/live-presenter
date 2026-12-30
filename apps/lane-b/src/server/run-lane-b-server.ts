import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createAsrStartOptionsFromManifest } from "../asr/asr-provider.js";
import { createAsrProviderFromEnv } from "../asr/create-asr-provider-from-env.js";
import type { Manifest } from "@live-presenter/contracts";
import {
  createCloudQaMatcherFromEnv,
  createCloudRouterProviderFromEnv
} from "../router/cloud-router-provider.js";
import { createLaneBWsServer } from "./lane-b-ws-server.js";

function isTruthyEnv(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

async function main(): Promise<void> {
  const manifestPath =
    process.env.MANIFEST_PATH !== undefined
      ? resolve(process.env.MANIFEST_PATH)
      : resolve(fileURLToPath(new URL("../../../../examples/manifest.example.json", import.meta.url)));
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  const host = process.env.LANE_B_HOST ?? "127.0.0.1";
  const port = Number(process.env.LANE_B_PORT ?? "8787");

  const presenterCreated = createAsrProviderFromEnv({
    env: process.env,
    role: "mic_presenter",
    mode: "server"
  });
  const presenterAsrProvider = presenterCreated.provider;
  await presenterAsrProvider.start(createAsrStartOptionsFromManifest(manifest.meta, "auto"));

  const qaCreated = isTruthyEnv(process.env.QA_ASR_ENABLED)
    ? createAsrProviderFromEnv({
        env: process.env,
        role: "mic_qa",
        mode: "server"
      })
    : undefined;
  const qaAsrProvider = qaCreated?.provider;
  if (qaAsrProvider !== undefined) {
    await qaAsrProvider.start(createAsrStartOptionsFromManifest(manifest.meta, "auto"));
  }

  const semanticProvider = createCloudRouterProviderFromEnv(process.env);
  const qaSemanticMatcher = createCloudQaMatcherFromEnv(process.env);

  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider,
    ...(qaAsrProvider === undefined ? {} : { qaAsrProvider }),
    createProxyAsrProvider: (role) =>
      createAsrProviderFromEnv({ env: process.env, role, mode: "server" }).provider,
    ...(semanticProvider === undefined ? {} : { semanticProvider }),
    ...(qaSemanticMatcher === undefined ? {} : { qaSemanticMatcher }),
    host,
    port
  });

  console.log(
    `[lane-b] WebSocket server listening on ${server.wsBaseUrl} (/ws/session, /ws/asr-proxy, /health, /trace) asr=${presenterCreated.label}${qaCreated ? ` qaAsr=${qaCreated.label}` : ""}${semanticProvider ? " semantic=enabled" : ""}`
  );

  const shutdown = async (): Promise<void> => {
    await server.close();
    await presenterAsrProvider.stop();
    if (qaAsrProvider !== undefined) {
      await qaAsrProvider.stop();
    }
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

main().catch((error: unknown) => {
  console.error(`[lane-b] Server startup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

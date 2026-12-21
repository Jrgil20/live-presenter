import raw from "../../../examples/manifest.example.json";
import { createWhitelist, type Manifest } from "@live-presenter/contracts";

export const manifest = raw as Manifest;
export const whitelist = createWhitelist(manifest);

/** Manifest asset paths are relative to the site root. */
export const assetUrl = (path: string): string => `/${path.replace(/^\/+/, "")}`;

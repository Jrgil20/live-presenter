import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import raw from "../../../../examples/manifest.example.json";
import type { Manifest } from "@live-presenter/contracts";
import { checkInventory, listAssets, loadApproval, saveApproval } from "./approval";

const manifest = raw as Manifest;
const assets = listAssets(manifest);

type Files = Record<string, { bytes: number[]; type?: string; status?: number }>;
function serve(files: Files) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.cache).toBe("no-store");
      const f = files[url.replace(/^\//, "")];
      if (!f) throw new TypeError("network");
      return new Response(new Uint8Array(f.bytes), {
        status: f.status ?? 200,
        headers: { "content-type": f.type ?? "image/png" }
      });
    })
  );
}
const all = (fill = 1): Files => Object.fromEntries(assets.map((a, i) => [a, { bytes: [fill, i] }]));
const fp = async (m: Manifest = manifest) => {
  const r = await checkInventory(m);
  if (!r.ok) throw new Error("expected ok");
  return r.fingerprint;
};

afterEach(() => vi.unstubAllGlobals());

describe("listAssets", () => {
  it("is unique and sorted, from images and cards", () => {
    expect(assets).toEqual([
      "assets/problem-static-deck.png",
      "assets/qa/closed-inventory.png",
      "assets/qa/latency-budget.png",
      "assets/qa/router-provider.png"
    ]);
  });
  it("dedupes", () => {
    const m = structuredClone(manifest);
    m.qa_bank[1]!.card_payload.visual_asset_url = m.qa_bank[0]!.card_payload.visual_asset_url;
    expect(listAssets(m)).toHaveLength(3);
  });
});

describe("checkInventory", () => {
  it("returns a hex sha-256", async () => {
    serve(all());
    expect(await fp()).toMatch(/^[0-9a-f]{64}$/);
  });
  it("ignores object key order", async () => {
    serve(all());
    const reordered = JSON.parse(JSON.stringify(manifest, (_k, v) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)) as Manifest;
    expect(await fp(reordered)).toBe(await fp());
  });
  it("changes with array order", async () => {
    serve(all());
    const m = structuredClone(manifest);
    m.qa_bank.reverse();
    expect(await fp(m)).not.toBe(await fp());
  });
  it("changes with a text change", async () => {
    serve(all());
    const m = structuredClone(manifest);
    m.nodes[0]!.title += "!";
    expect(await fp(m)).not.toBe(await fp());
  });
  it("changes when the same URL serves other bytes", async () => {
    serve(all(1));
    const a = await fp();
    serve(all(2));
    expect(await fp()).not.toBe(a);
  });
  it("changes when bytes move from one asset to the next", async () => {
    const [a, b] = assets as [string, string];
    serve({ ...all(), [a]: { bytes: [1, 2] }, [b]: { bytes: [3] } });
    const before = await fp();
    serve({ ...all(), [a]: { bytes: [1] }, [b]: { bytes: [2, 3] } });
    expect(await fp()).not.toBe(before);
  });
  it("changes when two assets swap bytes", async () => {
    const files = all();
    serve(files);
    const a = await fp();
    const [x, y] = [assets[0]!, assets[1]!];
    serve({ ...files, [x]: files[y]!, [y]: files[x]! });
    expect(await fp()).not.toBe(a);
  });
  it("treats an HTML 200 as missing and reports all missing assets", async () => {
    const files = all();
    serve({ ...files, [assets[0]!]: { bytes: [60], type: "text/html" }, [assets[2]!]: { bytes: [1], status: 404 } });
    delete files[assets[3]!];
    const r = await checkInventory(manifest);
    expect(r).toEqual({ ok: false, missingAssets: [assets[0], assets[2]] });
  });
  it("treats a network failure and an empty body as missing", async () => {
    const files = all();
    delete files[assets[1]!];
    serve({ ...files, [assets[2]!]: { bytes: [] } });
    const r = await checkInventory(manifest);
    expect(r).toEqual({ ok: false, missingAssets: [assets[1], assets[2]] });
  });
});

describe("approval storage", () => {
  const rec = { presentationId: "p", approvedBy: "Jean", approvedAt: "2026-12-16T00:00:00Z", fingerprint: "ab" };
  beforeEach(() => localStorage.clear());
  it("round-trips", () => {
    saveApproval(rec);
    expect(loadApproval("p")).toEqual(rec);
  });
  it("returns null when missing or malformed", () => {
    expect(loadApproval("p")).toBeNull();
    localStorage.setItem("live-presenter:approval:p", "{nope");
    expect(loadApproval("p")).toBeNull();
    localStorage.setItem("live-presenter:approval:p", JSON.stringify({ fingerprint: 3 }));
    expect(loadApproval("p")).toBeNull();
  });
  it("load returns null when storage throws; save propagates", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    expect(loadApproval("p")).toBeNull();
    spy.mockRestore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(() => saveApproval(rec)).toThrow();
    vi.restoreAllMocks();
  });
});

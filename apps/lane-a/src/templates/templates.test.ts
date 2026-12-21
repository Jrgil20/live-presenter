import { Mesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { manifest } from "../manifest";
import { compose, nodeKind, slotFor, supportsSlots } from "./compositions";
import { TEMPLATE_IDS } from "./ids";
import { defaultTemplate, findTemplate, templates } from "./index";
import type { HeroKind } from "./types";

const KINDS: HeroKind[] = ["intro", "problem", "architecture", "metrics"];

// jsdom has no 2D canvas; the paper and denim textures only need these calls.
beforeEach(() => {
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
});
afterEach(() => vi.restoreAllMocks());

describe("registry", () => {
  it("has 15 templates with unique ids, names and order", () => {
    expect(templates).toHaveLength(15);
    for (const key of ["id", "name", "order"] as const) expect(new Set(templates.map((t) => t[key])).size).toBe(15);
    expect(templates.map((t) => t.order)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it("finds by id and returns null for anything else", () => {
    expect(findTemplate("picnic")?.name).toBe("Picnic");
    expect(findTemplate("nope")).toBeNull();
    expect(findTemplate(undefined)).toBeNull();
    expect(defaultTemplate).toBe(templates[0]);
  });

  it("keeps the lightweight id list in sync with the template registry", () => {
    expect([...TEMPLATE_IDS].sort()).toEqual(templates.map((t) => t.id).sort());
  });

  it.each(templates.map((t) => [t.id, t] as const))("%s builds an object for every kind of topic", (_, template) => {
    for (const kind of KINDS) {
      let meshes = 0;
      template.createHero(kind, template).traverse((o) => {
        if (!(o instanceof Mesh)) return;
        meshes++;
        const { array } = o.geometry.getAttribute("position");
        expect(array.length).toBeGreaterThan(0);
        expect(array.every(Number.isFinite)).toBe(true);
      });
      expect(meshes).toBeGreaterThan(0);
    }
  });
});

describe("compositions", () => {
  const step = (component_type: string) => ({ step_id: component_type, component_type, payload: {} }) as never;

  it("reads the kind of topic from its steps", () => {
    expect(manifest.nodes.map(nodeKind)).toEqual(["intro", "problem", "architecture", "metrics"]);
  });

  it("uses the designed slots only for a heading plus one or two steps", () => {
    expect(manifest.nodes.every((n) => supportsSlots(n.steps))).toBe(true);
    expect(supportsSlots([step("heading"), step("image"), step("image"), step("image")])).toBe(false);
    expect(supportsSlots([step("image")])).toBe(false);
    expect(supportsSlots([step("heading"), step("heading")])).toBe(false);
  });

  it("keeps every slot inside the 1920 px canvas", () => {
    for (const t of templates)
      for (const n of manifest.nodes) {
        const layout = compose(t.composition, nodeKind(n));
        n.steps.forEach((s, i) => {
          const slot = slotFor(layout, s, i);
          expect(slot.x).toBeGreaterThanOrEqual(0);
          expect(slot.x + slot.width).toBeLessThanOrEqual(1920);
        });
      }
  });
});

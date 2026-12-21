import { describe, expect, it } from "vitest";
import { manifest } from "../manifest";
import type { ManifestNode } from "@live-presenter/contracts";
import { CAMERA_DISTANCE, edgePairs, FlightCamera, stationPositions } from "./flight";

const node = (id: string, x: number, y = 0, to: string[] = []) =>
  ({ topic_id: id, connected_to: to, spatial: { x, y, z: 0, tilt_deg: 0 } }) as unknown as ManifestNode;
const overlap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) < 19.2 && Math.abs(a.y - b.y) < 10.8;
const settle = (f: FlightCamera, seconds = 3) => {
  for (let t = 0; t < seconds; t += 1 / 60) f.tick(1 / 60, false);
};

describe("stationPositions", () => {
  it("keeps the demo topics apart", () => {
    const p = [...stationPositions(manifest.nodes).values()];
    p.forEach((a, i) => p.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it("spreads topics that the manifest places close together, keeping their arrangement", () => {
    const p = stationPositions([node("a", 0), node("b", 0.1), node("c", 0.1, 0.2)]);
    const [a, b, c] = [p.get("a")!, p.get("b")!, p.get("c")!];
    expect(overlap(a, b) || overlap(b, c) || overlap(a, c)).toBe(false);
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.x).toBe(c.x);
  });

  it("lines topics up in order when two share one position", () => {
    const p = stationPositions([node("a", 1), node("b", 1), node("c", 5)]);
    expect(p.get("a")!.x).toBeLessThan(p.get("b")!.x);
    expect(p.get("b")!.x).toBeLessThan(p.get("c")!.x);
  });
});

describe("edgePairs", () => {
  it("returns one edge per connected pair and skips unknown targets", () => {
    expect(edgePairs([node("a", 0, 0, ["b", "zzz"]), node("b", 5, 0, ["a", "c"]), node("c", 9)])).toEqual([["a", "b"], ["b", "c"]]);
  });
});

describe("FlightCamera", () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 60, y: 2, z: -4 };

  it("pulls back on the way and lands facing the topic", () => {
    const f = new FlightCamera("a", a);
    f.go("b", b);
    let furthest = 0;
    for (let t = 0; t < 3; t += 1 / 60) {
      f.tick(1 / 60, false);
      furthest = Math.max(furthest, f.z.value);
    }
    expect(furthest).toBeGreaterThan(CAMERA_DISTANCE + 2);
    expect(f.x.value).toBeCloseTo(60, 1);
    expect(f.z.value).toBeCloseTo(CAMERA_DISTANCE - 4, 1);
    expect(f.flying).toBe(false);
  });

  it("turns around mid-flight without jumping", () => {
    const f = new FlightCamera("a", a);
    f.go("b", b);
    settle(f, 0.2);
    const { value, velocity } = f.x;
    f.go("a", a);
    expect(f.x).toEqual({ value, velocity });
    settle(f);
    expect(f.x.value).toBeCloseTo(0, 1);
  });

  it("stays stable after a long pause between frames", () => {
    const f = new FlightCamera("a", a);
    f.go("b", b);
    f.tick(30, false);
    expect(Math.abs(f.x.value)).toBeLessThan(60);
  });

  it("cuts under reduced motion", () => {
    const f = new FlightCamera("a", a);
    f.go("b", b);
    f.tick(1 / 60, true);
    expect(f.x.value).toBe(60);
    expect(f.flying).toBe(false);
  });
});

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { cameraTarget, edgeGeometry, edgeTransform, panelPose, useCamera } from "./camera";

const spatial = { x: 4.5, y: 0.4, z: -1.2, tilt_deg: -3 };

describe("cameraTarget", () => {
  it("cancels the panel position and tilt, so it lands centred and facing the viewer", () => {
    const p = panelPose(spatial);
    const c = cameraTarget(spatial);
    expect(p.x + c.x).toBe(0);
    expect(p.y + c.y).toBe(0);
    expect(p.z + c.z).toBe(0);
    expect(p.rotateY + c.rotateY).toBe(0);
  });

  it("is the identity for the origin node", () => {
    expect(cameraTarget({ x: 0, y: 0, z: 0, tilt_deg: 0 })).toEqual({ x: 0, y: 0, z: 0, rotateY: 0 });
  });
});

describe("edgeGeometry", () => {
  it("spans the two centres", () => {
    const g = edgeGeometry({ x: 0, y: 0, z: 0, tilt_deg: 0 }, { x: 1, y: 0, z: 0, tilt_deg: 0 });
    expect(g.length).toBe(2400);
    expect(g.x).toBe(1200);
    expect(g.rotateZ).toBe(0);
    expect(g.rotateY).toBeCloseTo(0);
  });
});

describe("useCamera", () => {
  const a = cameraTarget({ x: 0, y: 0, z: 0, tilt_deg: 0 });
  const b = cameraTarget(spatial);

  it("starts in place", () => {
    const { result } = renderHook(() => useCamera(b, false));
    expect(result.current.x.get()).toBe(b.x);
  });

  it("jumps in one step under reduced motion", () => {
    const { result, rerender } = renderHook(({ t }) => useCamera(t, true), { initialProps: { t: a } });
    rerender({ t: b });
    expect(result.current.x.get()).toBe(b.x);
    expect(result.current.rotateY.get()).toBe(b.rotateY);
  });

  it("flies, not jumps, otherwise", () => {
    const { result, rerender } = renderHook(({ t }) => useCamera(t, false), { initialProps: { t: a } });
    rerender({ t: b });
    expect(result.current.x.get()).not.toBe(b.x);
  });

  it("stops a flight in progress when motion becomes reduced", async () => {
    const { result, rerender } = renderHook(({ t, r }) => useCamera(t, r), { initialProps: { t: a, r: false } });
    rerender({ t: b, r: false });
    rerender({ t: b, r: true });
    expect(result.current.x.isAnimating()).toBe(false);
    expect(result.current.x.get()).toBe(b.x);
  });
});

describe("edge transform", () => {
  it("ends at the far panel in both directions", () => {
    const origin = { x: 0, y: 0, z: 0, tilt_deg: 0 };
    for (const [a, b] of [[origin, spatial], [spatial, origin]] as const) {
      const g = edgeGeometry(a, b);
      const [ry, rz] = [(g.rotateY * Math.PI) / 180, (g.rotateZ * Math.PI) / 180];
      const half = g.length / 2;
      // rotateZ(rotateY(half, 0, 0)), the order in the string.
      const end = [g.x + half * Math.cos(ry) * Math.cos(rz), g.y + half * Math.cos(ry) * Math.sin(rz), g.z - half * Math.sin(ry)];
      expect(end[0]).toBeCloseTo(panelPose(b).x);
      expect(end[1]).toBeCloseTo(panelPose(b).y);
      expect(end[2]).toBeCloseTo(panelPose(b).z - 200);
      expect(edgeTransform(g)).toMatch(/rotateZ\(.*rotateY\(/);
    }
  });
});

describe("edge depth", () => {
  it("stays behind both panels along its whole length", () => {
    const from = { x: 0, y: 0, z: 0, tilt_deg: 0 };
    const g = edgeGeometry(from, spatial);
    const slope = (panelPose(spatial).z - panelPose(from).z) / panelPose(spatial).x;
    const atCentre = g.z - slope * g.x;
    // Half a panel (800 px) to either side of the panel centre.
    expect(atCentre + Math.abs(slope) * 800).toBeLessThan(0);
  });
});

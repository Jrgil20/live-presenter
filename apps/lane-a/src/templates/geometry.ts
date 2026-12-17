import * as T from "three";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";
import type { Template } from "./types";

export function material(t: Template, color = t.metal) {
  return new T.MeshPhysicalMaterial({
    color,
    metalness: t.metalness,
    roughness: t.roughness,
    clearcoat: t.roughness > 0.7 ? 0 : t.metalness > 0.5 ? 1 : 0.25,
    side: T.DoubleSide
  });
}
export function mesh(
  g: T.BufferGeometry,
  m: T.Material,
  p: [number, number, number] = [0, 0, 0],
  r: [number, number, number] = [0, 0, 0],
  s: [number, number, number] = [1, 1, 1]
) {
  const result = new T.Mesh(g, m);
  result.position.set(...p);
  result.rotation.set(...r);
  result.scale.set(...s);
  return result;
}
export function group(...objects: T.Object3D[]) {
  const g = new T.Group();
  if (objects.length) g.add(...objects);
  return g;
}
export function tube(points: T.Vector3[], radius = 0.15, segments = 100) {
  return new T.TubeGeometry(new T.CatmullRomCurve3(points), segments, radius, 10, false);
}
export function curve(fn: (t: number) => [number, number, number], radius = 0.15, count = 70) {
  return tube(
    Array.from({ length: count }, (_, i) => new T.Vector3(...fn(i / (count - 1)))),
    radius
  );
}
export function extrude(shape: T.Shape, depth = 0.3, bevel = 0.07) {
  return new T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    steps: 1,
    curveSegments: 48
  });
}
export function rectangle(w: number, h: number, depth = 0.2) {
  return extrude(
    new T.Shape()
      .moveTo(-w / 2, -h / 2)
      .lineTo(w / 2, -h / 2)
      .lineTo(w / 2, h / 2)
      .lineTo(-w / 2, h / 2)
      .closePath(),
    depth
  );
}
export function ring(rx: number, ry: number, inner = 0.55, depth = 0.35) {
  const s = new T.Shape();
  s.absellipse(0, 0, rx, ry, 0, Math.PI * 2, false, 0);
  const hole = new T.Path();
  hole.absellipse(0, 0, rx * inner, ry * inner, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  return extrude(s, depth);
}
export function star(points = 8, outer = 2.3, inner = 1.15, depth = 0.4) {
  const shape = new T.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points;
    const r = i % 2 ? inner : outer;
    if (!i) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return extrude(shape.closePath(), depth, 0.1);
}
export function fold(w = 3, h = 5, amplitude = 0.7, frequency = 2) {
  return new ParametricGeometry(
    (u, v, p) =>
      p.set((u - 0.5) * w, (v - 0.5) * h, Math.sin(u * Math.PI * frequency + v * 1.3) * amplitude + Math.sin(v * Math.PI) * 0.35),
    48,
    48
  );
}
export function grain(mode: "stone" | "denim" | "paper", color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 128);
  let seed = 721;
  for (let i = 0; i < 1800; i++) {
    seed = (seed * 16807) % 2147483647;
    const x = seed % 128;
    seed = (seed * 16807) % 2147483647;
    const y = seed % 128;
    ctx.fillStyle = i % 2 ? "#ffffff20" : "#00000018";
    ctx.fillRect(x, y, mode === "denim" ? 5 : 1, 1);
  }
  if (mode === "denim") {
    ctx.strokeStyle = "#b8c6da35";
    ctx.lineWidth = 0.6;
    for (let x = -128; x < 128; x += 4) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
    }
  }
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}
export function disposeObject(root: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  const textures = new Set<T.Texture>();
  root.traverse((object) => {
    if (!(object instanceof T.Mesh)) return;
    geometries.add(object.geometry);
    for (const m of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(m);
      for (const value of Object.values(m)) if (value instanceof T.Texture) textures.add(value);
    }
  });
  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
}

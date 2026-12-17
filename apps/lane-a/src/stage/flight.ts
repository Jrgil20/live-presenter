import type { ManifestNode } from "@live-presenter/contracts";

/** One world unit is 100 CSS px. At this distance a station fills the 1920 x 1080 canvas exactly. */
export const PX = 100;
export const CAMERA_DISTANCE = 14.4;
export const FOV = (Math.atan(5.4 / CAMERA_DISTANCE) * 360) / Math.PI;

const STATION = { width: 20, height: 12 };
const STIFFNESS = 120;
const DAMPING = 20;

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Manifest coordinates to world units, spread until no two stations overlap. tilt_deg is not used: text always faces the audience. */
export function stationPositions(nodes: readonly ManifestNode[]): Map<string, Point> {
  const base = nodes.map(({ spatial: s }) => ({ x: s.x * 5, y: s.y * 3, z: s.z * 2 }));
  let spread = 1;
  base.forEach((a, i) =>
    base.slice(i + 1).forEach((b) => {
      const needed = Math.min(STATION.width / Math.abs(a.x - b.x), STATION.height / Math.abs(a.y - b.y));
      spread = Math.max(spread, needed);
    })
  );
  return new Map(
    nodes.map((node, i) => {
      const p = base[i]!;
      return [
        node.topic_id,
        Number.isFinite(spread) ? { x: p.x * spread, y: p.y * spread, z: p.z } : { x: i * STATION.width * 1.1, y: 0, z: 0 }
      ];
    })
  );
}

/** One edge per connected pair, in manifest order. */
export function edgePairs(nodes: readonly ManifestNode[]): [string, string][] {
  const ids = new Set(nodes.map((n) => n.topic_id));
  const pairs = new Map<string, [string, string]>();
  for (const { topic_id: from, connected_to } of nodes)
    for (const to of connected_to) {
      const key = [from, to].sort().join("|");
      if (ids.has(to) && !pairs.has(key)) pairs.set(key, [from, to]);
    }
  return [...pairs.values()];
}

interface Axis {
  value: number;
  velocity: number;
}

function spring(axis: Axis, target: number, dt: number) {
  axis.velocity += (STIFFNESS * (target - axis.value) - DAMPING * axis.velocity) * dt;
  axis.value += axis.velocity * dt;
}

/** Shared by the WebGL camera and the HTML layer, so text and objects move as one. A new target keeps position and velocity. */
export class FlightCamera {
  readonly x: Axis;
  readonly y: Axis;
  readonly z: Axis;
  from: string;
  private elapsed = Infinity;
  private distance = 0;

  constructor(
    public target: string,
    private goal: Point
  ) {
    this.from = target;
    this.x = { value: goal.x, velocity: 0 };
    this.y = { value: goal.y, velocity: 0 };
    this.z = { value: goal.z + CAMERA_DISTANCE, velocity: 0 };
  }

  go(target: string, goal: Point) {
    if (target === this.target) return;
    this.from = this.target;
    this.target = target;
    this.goal = goal;
    this.elapsed = 0;
    this.distance = Math.hypot(goal.x - this.x.value, goal.y - this.y.value);
  }

  tick(dt: number, reduced: boolean) {
    const { x, y, z } = this.goal;
    if (reduced) {
      for (const [axis, value] of [[this.x, x], [this.y, y], [this.z, z + CAMERA_DISTANCE]] as const) {
        axis.value = value;
        axis.velocity = 0;
      }
      this.elapsed = Infinity;
      return;
    }
    // A hidden tab resumes with a long gap; fixed small steps keep the spring stable.
    const total = Math.min(dt, 0.08);
    const count = Math.max(1, Math.ceil(total * 120));
    for (let i = 0; i < count; i++) {
      const h = total / count;
      this.elapsed += h;
      const pullback = Math.min(12, this.distance * 0.23) * Math.sin(Math.PI * Math.min(this.elapsed / 0.45, 1));
      spring(this.x, x, h);
      spring(this.y, y + pullback * 0.07, h);
      spring(this.z, z + CAMERA_DISTANCE + pullback, h);
    }
  }

  get flying(): boolean {
    const { x, y, z } = this.goal;
    const offset = Math.max(Math.abs(this.x.value - x), Math.abs(this.y.value - y), Math.abs(this.z.value - z - CAMERA_DISTANCE));
    const speed = Math.max(Math.abs(this.x.velocity), Math.abs(this.y.velocity), Math.abs(this.z.velocity));
    return offset > 0.01 || speed > 0.1;
  }
}

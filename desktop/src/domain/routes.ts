import type { Device, Link, Plan } from "./types";
import { floorElevation } from "./architecture";
import { radioFor } from './radios';
import { DEFAULT_RF_SETTINGS } from './profiles';

export type CablePoint = [number, number, number];
export const FLOOR_HEIGHT = 3.6;
export function linkPath(
  from: Device,
  to: Device,
  spacing = FLOOR_HEIGHT,
  elevations?: number[],
): CablePoint[] {
  const y = (floor: number) => elevations?.[floor] ?? floor * spacing;
  const height = (d: Device) =>
    d.type === "rack" || d.type === "server"
      ? 1.5
      : d.type === "computer"
        ? 0.82
        : d.type === 'ap' ? 2.7
        : 0.85;
  const start: CablePoint = [from.x, y(from.floor) + height(from), from.z];
  const end: CablePoint = [to.x, y(to.floor) + height(to), to.z];
  const trayA = y(from.floor) + 1.65;
  const trayB = y(to.floor) + 1.65;
  return from.floor === to.floor
    ? [
        start,
        [from.x, trayA, from.z],
        [to.x, trayA, from.z],
        [to.x, trayA, to.z],
        end,
      ]
    : [
        start,
        [from.x, trayA, from.z],
        [0.6, trayA, from.z],
        [0.6, trayA, 0.6],
        [0.6, trayB, 0.6],
        [to.x, trayB, 0.6],
        [to.x, trayB, to.z],
        end,
      ];
}

export function estimatedLinkLength(
  from: Device,
  to: Device,
  spacing = FLOOR_HEIGHT,
  elevations?: number[],
): number {
  const points = linkPath(from, to, spacing, elevations);
  const measured = points
    .slice(1)
    .reduce(
      (sum, point, i) =>
        sum +
        point.reduce(
          (length, axis, j) => length + Math.abs(axis - points[i][j]),
          0,
        ),
      0,
    );
  return Math.ceil((measured + 3) * 1.15);
}

export function estimatedPathLength(points: CablePoint[]): number {
  const measured = points
    .slice(1)
    .reduce(
      (sum, point, index) =>
        sum +
        Math.hypot(
          point[0] - points[index][0],
          point[1] - points[index][1],
          point[2] - points[index][2],
        ),
      0,
    );
  return Math.ceil((measured + 3) * 1.15);
}

/** Resolve saved physical waypoints while keeping both ends attached to current devices. */
export function resolveLinkPath(
  plan: Plan,
  link: Link,
  spacing = FLOOR_HEIGHT,
): CablePoint[] {
  const from = plan.devices.find((device) => device.id === link.from);
  const to = plan.devices.find((device) => device.id === link.to);
  if (!from || !to)
    throw new Error("El cable no tiene dos equipos válidos como extremos.");
  const override = plan.edits?.cableRoutes.find(
    (route) => route.linkId === link.id,
  );
  const elevations = Array.from({ length: plan.brief.floors }, (_, i) =>
    floorElevation(plan, i, spacing - FLOOR_HEIGHT),
  );
  const normal = linkPath(from, to, spacing, elevations);
  if(from.type==='ap')normal[0][1]=elevations[from.floor]+radioFor(plan,from.id,plan.rf || DEFAULT_RF_SETTINGS).heightM;
  if(to.type==='ap')normal[normal.length-1][1]=elevations[to.floor]+radioFor(plan,to.id,plan.rf || DEFAULT_RF_SETTINGS).heightM;
  if (!override?.via.length) return normal;
  const points: CablePoint[] = [normal[0], normal[1]];
  const add = (point: CablePoint) => {
    const previous = points[points.length - 1];
    if (point.some((axis, index) => Math.abs(axis - previous[index]) > 1e-6))
      points.push([...point]);
  };
  const orthogonal = (target: CablePoint) => {
    for (const axis of [0, 2, 1]) {
      const next: CablePoint = [...points[points.length - 1]];
      next[axis] = target[axis];
      add(next);
    }
  };
  const via = override.via.map((point): CablePoint => {
    let floor = plan.brief.floors - 1;
    while (floor > 0 && point[1] < floorElevation(plan, floor)) floor--;
    return [point[0], point[1] + floor * (spacing - FLOOR_HEIGHT), point[2]];
  });
  orthogonal(via[0]);
  via.slice(1).forEach(add);
  orthogonal(normal[normal.length - 2]);
  add(normal[normal.length - 1]);
  return points;
}

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Plan, PolygonBoundary } from "../domain/types";
import {
  floorBoundary,
  resolveWalls,
  WALL_MATERIALS,
} from "../domain/architecture";

export function surfaceGeometry(boundary: PolygonBoundary, depth = 0) {
  const shape = new THREE.Shape(
    boundary.outer.map(([x, z]) => new THREE.Vector2(x, -z)),
  );
  for (const hole of boundary.holes || [])
    shape.holes.push(
      new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))),
    );
  const geometry = depth
    ? new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 })
    : new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  if (depth) geometry.translate(0, -depth, 0);
  return geometry;
}
export default function ArchitectureMeshes({
  plan,
  floor,
  cutaway,
}: {
  plan: Plan;
  floor: number;
  cutaway: boolean;
}) {
  const meshes = useMemo(() => {
    const groups = new Map<string, THREE.BufferGeometry[]>();
    const add = (color: string, geometry: THREE.BufferGeometry) => {
      const a = groups.get(color) || [];
      a.push(geometry);
      groups.set(color, a);
    };
    for (const w of resolveWalls(plan).filter(
      (w) => w.floor === floor && w.enabled,
    )) {
      const height = cutaway ? Math.min(0.95, w.height) : w.height,
        angle = -Math.atan2(w.end[1] - w.start[1], w.end[0] - w.start[0]);
      const box = (
        left: number,
        right: number,
        bottom: number,
        top: number,
        color: string,
        thickness = w.thickness,
      ) => {
        if (right - left < 0.001 || top - bottom < 0.001) return;
        const d = (left + right) / 2 / w.length,
          geo = new THREE.BoxGeometry(right - left, top - bottom, thickness);
        geo.rotateY(angle);
        geo.translate(
          w.start[0] + (w.end[0] - w.start[0]) * d,
          (bottom + top) / 2 + 0.05,
          w.start[1] + (w.end[1] - w.start[1]) * d,
        );
        add(color, geo);
      };
      const xs = [
        ...new Set([
          0,
          w.length,
          ...w.openings.flatMap((o) => [o.offset, o.offset + o.width]),
        ]),
      ].sort((a, b) => a - b);
      const ys = [
        ...new Set([
          0,
          height,
          ...w.openings.flatMap((o) => [
            Math.min(height, o.bottom),
            Math.min(height, o.bottom + o.height),
          ]),
        ]),
      ].sort((a, b) => a - b);
      for (let x = 0; x < xs.length - 1; x++)
        for (let y = 0; y < ys.length - 1; y++) {
          const cx = (xs[x] + xs[x + 1]) / 2,
            cy = (ys[y] + ys[y + 1]) / 2;
          const opening = w.openings.find(
            (o) =>
              cx > o.offset &&
              cx < o.offset + o.width &&
              cy > o.bottom &&
              cy < o.bottom + o.height,
          );
          if (!opening)
            box(
              xs[x],
              xs[x + 1],
              ys[y],
              ys[y + 1],
              WALL_MATERIALS[w.material].color,
            );
          else if (!opening.open)
            box(
              xs[x],
              xs[x + 1],
              ys[y],
              ys[y + 1],
              opening.type === "window" ? "#86bada" : "#b8a386",
              Math.min(0.045, w.thickness),
            );
        }
    }
    const walls = [...groups].map(([color, parts]) => {
      const geometry = mergeGeometries(parts)!;
      parts.forEach((p) => p.dispose());
      return { color, geometry };
    });
    return { walls, slab: surfaceGeometry(floorBoundary(plan, floor), 0.25) };
  }, [plan.design, plan.brief, floor, cutaway]);
  useEffect(
    () => () => {
      meshes.slab.dispose();
      meshes.walls.forEach((m) => m.geometry.dispose());
    },
    [meshes],
  );
  return (
    <group>
      <mesh geometry={meshes.slab} receiveShadow>
        <meshStandardMaterial
          color="#e4eaf2"
          roughness={0.9}
          side={THREE.DoubleSide}
        />
      </mesh>
      {meshes.walls.map(({ color, geometry }) => (
        <mesh key={color} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color={color} roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

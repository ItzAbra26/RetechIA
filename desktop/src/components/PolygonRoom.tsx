import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Room } from "../domain/types";
import { roomBoundary, roomEdges } from "../domain/geometry";

export default function PolygonRoom({
  room,
  color,
  floorOnly = false,
}: {
  room: Room;
  color: string;
  floorOnly?: boolean;
}) {
  const geometries = useMemo(() => {
    const boundary = roomBoundary(room),
      shape = new THREE.Shape(
        boundary.outer.map(([x, z]) => new THREE.Vector2(x, -z)),
      );
    for (const hole of boundary.holes || [])
      shape.holes.push(
        new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))),
      );
    const floor = new THREE.ShapeGeometry(shape);
    floor.rotateX(-Math.PI / 2);
    floor.translate(0, 0.065, 0);
    const walls: THREE.BufferGeometry[] = [],
      caps: THREE.BufferGeometry[] = [];
    for (const edge of roomEdges(room)) {
      const dx = edge.end[0] - edge.start[0],
        dz = edge.end[1] - edge.start[1],
        length = Math.hypot(dx, dz),
        rotation = -Math.atan2(dz, dx),
        x = (edge.start[0] + edge.end[0]) / 2,
        z = (edge.start[1] + edge.end[1]) / 2;
      if (length < 0.001) continue;
      const wall = new THREE.BoxGeometry(length, 0.7, 0.1);
      wall.rotateY(rotation);
      wall.translate(x, 0.39, z);
      walls.push(wall);
      const cap = new THREE.BoxGeometry(length, 0.035, 0.11);
      cap.rotateY(rotation);
      cap.translate(x, 0.76, z);
      caps.push(cap);
    }
    const wall = walls.length ? mergeGeometries(walls) : null,
      cap = caps.length ? mergeGeometries(caps) : null;
    walls.forEach((geometry) => geometry.dispose());
    caps.forEach((geometry) => geometry.dispose());
    return { floor, wall, cap };
  }, [room]);
  useEffect(
    () => () => {
      geometries.floor.dispose();
      geometries.wall?.dispose();
      geometries.cap?.dispose();
    },
    [geometries],
  );
  return (
    <group>
      <mesh geometry={geometries.floor} receiveShadow>
        <meshStandardMaterial
          color={color}
          roughness={0.9}
          side={THREE.DoubleSide}
        />
      </mesh>
      {!floorOnly && geometries.wall && (
        <mesh geometry={geometries.wall} receiveShadow castShadow>
          <meshStandardMaterial color="#fdfefe" roughness={0.85} />
        </mesh>
      )}
      {!floorOnly && geometries.cap && (
        <mesh geometry={geometries.cap} receiveShadow>
          <meshStandardMaterial color="#d6dfe9" roughness={0.8} />
        </mesh>
      )}
    </group>
  );
}

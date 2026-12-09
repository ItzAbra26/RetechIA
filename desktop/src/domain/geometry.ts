import clipping from "polygon-clipping";
import type { Polygon, MultiPolygon } from "polygon-clipping";
import type { PolygonBoundary, PointXZ, Room } from "./types";
const EPS = 1e-7;
export function ringArea(ring: PointXZ[]) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area / 2;
}
export function boundaryArea(boundary: PolygonBoundary) {
  return (
    Math.abs(ringArea(boundary.outer)) -
    (boundary.holes || []).reduce(
      (area, ring) => area + Math.abs(ringArea(ring)),
      0,
    )
  );
}
export function roomBoundary(room: Room): PolygonBoundary {
  return (
    room.boundary || {
      outer: [
        [room.x, room.z],
        [room.x + room.width, room.z],
        [room.x + room.width, room.z + room.depth],
        [room.x, room.z + room.depth],
      ],
    }
  );
}
export function boundaryBounds(boundary: PolygonBoundary) {
  const xs = boundary.outer.map((p) => p[0]),
    zs = boundary.outer.map((p) => p[1]);
  const x = Math.min(...xs),
    z = Math.min(...zs);
  return { x, z, width: Math.max(...xs) - x, depth: Math.max(...zs) - z };
}
export function boundaryRings(boundary: PolygonBoundary) {
  return [boundary.outer, ...(boundary.holes || [])];
}
export function roomEdges(room: Room) {
  return boundaryRings(roomBoundary(room)).flatMap((ring, ringIndex) =>
    ring.map((start, index) => ({
      id: `${room.id}:${ringIndex}:${index}`,
      start,
      end: ring[(index + 1) % ring.length],
    })),
  );
}
function onSegment(point: PointXZ, a: PointXZ, b: PointXZ) {
  return (
    Math.abs(
      (point[0] - a[0]) * (b[1] - a[1]) - (point[1] - a[1]) * (b[0] - a[0]),
    ) < EPS &&
    point[0] >= Math.min(a[0], b[0]) - EPS &&
    point[0] <= Math.max(a[0], b[0]) + EPS &&
    point[1] >= Math.min(a[1], b[1]) - EPS &&
    point[1] <= Math.max(a[1], b[1]) + EPS
  );
}
export function insideRing(
  point: PointXZ,
  ring: PointXZ[],
  includeBoundary = true,
) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (onSegment(point, a, b)) return includeBoundary;
    if (
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
export function boundaryContains(boundary: PolygonBoundary, point: PointXZ) {
  return (
    insideRing(point, boundary.outer) &&
    !(boundary.holes || []).some((hole) => insideRing(point, hole, true))
  );
}
export function roomContains(room: Room, x: number, z: number) {
  return boundaryContains(roomBoundary(room), [x, z]);
}
function geometry(boundary: PolygonBoundary): Polygon {
  return boundaryRings(boundary);
}
function multiArea(result: MultiPolygon) {
  return result.reduce(
    (area, polygon) =>
      area +
      Math.abs(ringArea(polygon[0])) -
      polygon.slice(1).reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0),
    0,
  );
}
export function roomsOverlap(a: Room, b: Room) {
  if (
    a.x + a.width <= b.x + EPS ||
    b.x + b.width <= a.x + EPS ||
    a.z + a.depth <= b.z + EPS ||
    b.z + b.depth <= a.z + EPS
  )
    return false;
  return (
    multiArea(
      clipping.intersection(
        geometry(roomBoundary(a)),
        geometry(roomBoundary(b)),
      ),
    ) > 1e-5
  );
}
export function roomContainsRectangle(
  room: Room,
  x: number,
  z: number,
  width: number,
  depth: number,
) {
  if (!room.boundary)
    return (
      x >= room.x - EPS &&
      z >= room.z - EPS &&
      x + width <= room.x + room.width + EPS &&
      z + depth <= room.z + room.depth + EPS
    );
  const rectangle: Polygon = [
    [
      [x, z],
      [x + width, z],
      [x + width, z + depth],
      [x, z + depth],
    ],
  ];
  return (
    multiArea(clipping.difference(rectangle, geometry(roomBoundary(room)))) <
    1e-6
  );
}
export function roomPath(room: Room) {
  return boundaryRings(roomBoundary(room))
    .map(
      (ring) =>
        ring
          .map((point, index) => `${index ? "L" : "M"}${point[0]} ${point[1]}`)
          .join(" ") + " Z",
    )
    .join(" ");
}
export function boundaryContainsBoundary(
  container: PolygonBoundary,
  content: PolygonBoundary,
) {
  return (
    multiArea(clipping.difference(geometry(content), geometry(container))) <
    1e-6
  );
}
export function boundaryPath(boundary: PolygonBoundary) {
  return boundaryRings(boundary)
    .map(
      (ring) =>
        ring.map(([x, z], i) => `${i ? "L" : "M"}${x} ${z}`).join(" ") + " Z",
    )
    .join(" ");
}
export function mapBoundary(
  boundary: PolygonBoundary,
  map: (point: PointXZ) => PointXZ,
): PolygonBoundary {
  return {
    outer: boundary.outer.map(map),
    ...(boundary.holes?.length
      ? { holes: boundary.holes.map((ring) => ring.map(map)) }
      : {}),
  };
}
function segmentCrosses(a: PointXZ, b: PointXZ, c: PointXZ, d: PointXZ) {
  const cross = (p: PointXZ, q: PointXZ, r: PointXZ) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const a1 = cross(a, b, c),
    a2 = cross(a, b, d),
    b1 = cross(c, d, a),
    b2 = cross(c, d, b);
  return (
    (a1 * a2 < -EPS && b1 * b2 < -EPS) ||
    onSegment(a, c, d) ||
    onSegment(b, c, d) ||
    onSegment(c, a, b) ||
    onSegment(d, a, b)
  );
}
export function validateBoundary(boundary: PolygonBoundary) {
  if (
    !boundary ||
    !Array.isArray(boundary.outer) ||
    !Array.isArray(boundary.holes || []) ||
    (boundary.holes?.length || 0) > 8
  )
    throw new Error("El contorno no es válido.");
  const rings = boundaryRings(boundary);
  for (const ring of rings) {
    if (
      !Array.isArray(ring) ||
      ring.length > 256 ||
      ring.some(
        (point) =>
          !Array.isArray(point) ||
          point.length !== 2 ||
          point.some((value) => !Number.isFinite(value) || value < 0),
      )
    )
      throw new Error(
        "Los contornos admiten hasta 256 vértices con coordenadas no negativas.",
      );
    if (ring.length < 3 || Math.abs(ringArea(ring)) < 0.01)
      throw new Error(
        "Un contorno necesita al menos tres vértices y superficie positiva.",
      );
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      if (
        Math.hypot(ring[i][0] - ring[next][0], ring[i][1] - ring[next][1]) <
        0.001
      )
        throw new Error(
          "El contorno contiene vértices consecutivos repetidos.",
        );
      for (let j = i + 1; j < ring.length; j++)
        if (
          j !== next &&
          (j + 1) % ring.length !== i &&
          segmentCrosses(
            ring[i],
            ring[next],
            ring[j],
            ring[(j + 1) % ring.length],
          )
        )
          throw new Error("El contorno se cruza o se toca a sí mismo.");
    }
  }
  for (let i = 1; i < rings.length; i++) {
    if (!rings[i].every((point) => insideRing(point, rings[0], false)))
      throw new Error(
        "Los huecos deben quedar completamente dentro del contorno exterior.",
      );
    for (let j = 0; j < i; j++)
      for (let a = 0; a < rings[i].length; a++)
        for (let b = 0; b < rings[j].length; b++)
          if (
            segmentCrosses(
              rings[i][a],
              rings[i][(a + 1) % rings[i].length],
              rings[j][b],
              rings[j][(b + 1) % rings[j].length],
            )
          )
            throw new Error(
              "Los huecos no pueden tocar o cruzar otros contornos.",
            );
    for (let j = 1; j < i; j++)
      if (
        insideRing(rings[i][0], rings[j]) ||
        insideRing(rings[j][0], rings[i])
      )
        throw new Error("Los huecos no pueden solaparse o anidarse.");
  }
  if (boundaryArea(boundary) < 0.05)
    throw new Error("La superficie útil del contorno es demasiado pequeña.");
}
export function computerSlots(room: Room): PointXZ[] {
  const cols = Math.floor((room.width - 1) / 1.5),
    rows = Math.floor((room.depth - 1) / 1.9),
    slots: PointXZ[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = room.x + room.width / 2 + (col - (cols - 1) / 2) * 1.5,
        z = room.z + room.depth / 2 - 0.27 + (row - (rows - 1) / 2) * 1.9;
      if (roomContainsRectangle(room, x - 0.625, z - 0.36, 1.25, 1.26))
        slots.push([x, z]);
    }
  return slots;
}
export function hardwareSlots(room: Room): PointXZ[] {
  const cols = Math.floor((room.width - 0.2) / 1.4),
    rows = Math.floor((room.depth - 0.2) / 1.4),
    slots: PointXZ[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = room.x + 0.7 + col * 1.4,
        z = room.z + 0.7 + row * 1.4;
      if (roomContainsRectangle(room, x - 0.45, z - 0.45, 0.9, 0.9))
        slots.push([x, z]);
    }
  return slots;
}

export function roomAnchor(room: Room): PointXZ {
  const center: PointXZ = [room.x + room.width / 2, room.z + room.depth / 2];
  if (roomContains(room, ...center)) return center;
  const edges = roomEdges(room);
  let best = roomBoundary(room).outer[0],
    distance = -1;
  for (let row = 0; row < 16; row++)
    for (let col = 0; col < 16; col++) {
      const point: PointXZ = [
        room.x + ((col + 0.5) * room.width) / 16,
        room.z + ((row + 0.5) * room.depth) / 16,
      ];
      if (!roomContains(room, ...point)) continue;
      const nearest = Math.min(
        ...edges.map(({ start, end }) => {
          const dx = end[0] - start[0],
            dz = end[1] - start[1],
            t = Math.max(
              0,
              Math.min(
                1,
                ((point[0] - start[0]) * dx + (point[1] - start[1]) * dz) /
                  (dx * dx + dz * dz),
              ),
            );
          return Math.hypot(
            point[0] - start[0] - t * dx,
            point[1] - start[1] - t * dz,
          );
        }),
      );
      if (nearest > distance) {
        best = point;
        distance = nearest;
      }
    }
  return best;
}

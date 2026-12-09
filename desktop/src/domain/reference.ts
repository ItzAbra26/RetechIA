import type {
  Brief,
  FloorPlanReference,
  PointXZ,
  ReferenceTransform,
} from "./types";

export function referenceTransform(
  reference: FloorPlanReference,
  brief: Brief,
): ReferenceTransform {
  if (reference.transform) return reference.transform;
  const scale = Math.min(
    brief.width / reference.width,
    brief.depth / reference.height,
  );
  const width = reference.width * scale,
    depth = reference.height * scale;
  return {
    x: (brief.width - width) / 2,
    z: (brief.depth - depth) / 2,
    width,
    depth,
    rotation: 0,
  };
}

function pixelPoint(
  point: PointXZ,
  ref: FloorPlanReference,
  t: ReferenceTransform,
): PointXZ {
  const a = (-t.rotation * Math.PI) / 180,
    dx = point[0] - t.x,
    dz = point[1] - t.z;
  return [
    ((dx * Math.cos(a) - dz * Math.sin(a)) * ref.width) / t.width,
    ((dx * Math.sin(a) + dz * Math.cos(a)) * ref.height) / t.depth,
  ];
}

export function calibrateReference(
  ref: FloorPlanReference,
  brief: Brief,
  a: PointXZ,
  b: PointXZ,
  distanceM: number,
): ReferenceTransform {
  const t = referenceTransform(ref, brief),
    measured = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!Number.isFinite(distanceM) || distanceM <= 0 || measured < 0.01)
    throw new Error(
      "Selecciona dos puntos separados e introduce una distancia real positiva.",
    );
  const pixelA = pixelPoint(a, ref, t),
    pixelB = pixelPoint(b, ref, t);
  if (
    [pixelA, pixelB].some(
      ([x, z]) => x < 0 || z < 0 || x > ref.width || z > ref.height,
    )
  )
    throw new Error(
      "Los dos puntos deben estar dentro de la imagen del plano.",
    );
  const factor = distanceM / measured;
  return {
    ...t,
    x: a[0] + (t.x - a[0]) * factor,
    z: a[1] + (t.z - a[1]) * factor,
    width: t.width * factor,
    depth: t.depth * factor,
    calibration: { pixelA, pixelB, distanceM },
  };
}

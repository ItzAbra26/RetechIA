import type {
  Brief,
  BuildingDesign,
  Plan,
  PointXZ,
  PolygonBoundary,
  WallDefinition,
  WallMaterial,
} from "./types";
import {
  boundaryBounds,
  boundaryContainsBoundary,
  boundaryRings,
  insideRing,
  roomBoundary,
  roomEdges,
  validateBoundary,
} from "./geometry";

export const WALL_MATERIALS: Record<
  WallMaterial,
  { label: string; loss: number; color: string }
> = {
  drywall: { label: "Tabique de yeso", loss: 3, color: "#eef1f6" },
  brick: { label: "Ladrillo", loss: 8, color: "#d7bca9" },
  concrete: { label: "Hormigón", loss: 15, color: "#adb6c2" },
  glass: { label: "Vidrio", loss: 3, color: "#afcddd" },
  wood: { label: "Madera", loss: 4, color: "#d6c3a7" },
  metal: { label: "Metal", loss: 25, color: "#8b9aac" },
};
export type ResolvedWall = WallDefinition & {
  start: PointXZ;
  end: PointXZ;
  length: number;
  label: string;
};
export function floorHeight(plan: Pick<Plan, "design">, floor: number) {
  return plan.design.floors?.find((f) => f.floor === floor)?.height ?? 3.6;
}
export function floorElevation(
  plan: Pick<Plan, "design">,
  floor: number,
  separation = 0,
) {
  let y = 0;
  for (let i = 0; i < floor; i++) y += floorHeight(plan, i) + separation;
  return y;
}
export function floorBoundary(
  plan: Pick<Plan, "brief" | "design">,
  floor: number,
): PolygonBoundary {
  return (
    plan.design.floors?.find((f) => f.floor === floor)?.boundary ?? {
      outer: [
        [0, 0],
        [plan.brief.width, 0],
        [plan.brief.width, plan.brief.depth],
        [0, plan.brief.depth],
      ],
    }
  );
}
export function pointInFloor(
  plan: Pick<Plan, "brief" | "design">,
  floor: number,
  x: number,
  z: number,
) {
  const b = floorBoundary(plan, floor);
  return (
    insideRing([x, z], b.outer) &&
    !(b.holes || []).some((r) => insideRing([x, z], r, false))
  );
}
function baseWalls(plan: Pick<Plan, "brief" | "design">): ResolvedWall[] {
  const output: ResolvedWall[] = [];
  const add = (
    id: string,
    label: string,
    floor: number,
    start: PointXZ,
    end: PointXZ,
    material: WallMaterial,
  ) =>
    output.push({
      id,
      edgeId: id,
      label,
      floor,
      start,
      end,
      length: Math.hypot(end[0] - start[0], end[1] - start[1]),
      material,
      thickness: material === "brick" ? 0.2 : 0.12,
      height: floorHeight(plan, floor) - 0.25,
      enabled: true,
      openings: [],
    });
  for (let f = 0; f < plan.brief.floors; f++)
    boundaryRings(floorBoundary(plan, f)).forEach((ring, r) =>
      ring.forEach((start, i) =>
        add(
          `floor:${f}:${r}:${i}`,
          `Fachada ${r ? "patio " : ""}${i + 1}`,
          f,
          start,
          ring[(i + 1) % ring.length],
          "brick",
        ),
      ),
    );
  for (const room of plan.design.rooms)
    for (const [i, e] of roomEdges(room).entries())
      add(
        e.id,
        `${room.name} · muro ${i + 1}`,
        room.floor,
        e.start,
        e.end,
        "drywall",
      );
  return output;
}
export function resolveWalls(
  plan: Pick<Plan, "brief" | "design">,
): ResolvedWall[] {
  const edits = new Map(
    plan.design.walls?.filter((w) => w.edgeId).map((w) => [w.edgeId, w]),
  );
  const walls = baseWalls(plan).map((w) => {
    const edit = edits.get(w.edgeId);
    return edit
      ? { ...w, ...edit, start: w.start, end: w.end, length: w.length }
      : w;
  });
  for (const w of plan.design.walls || [])
    if (!w.edgeId && w.start && w.end)
      walls.push({
        ...w,
        start: w.start,
        end: w.end,
        length: Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]),
        label: "Muro independiente",
      });
  // Exact shared edges have a single physical wall; edited definitions take precedence.
  const map = new Map<string, ResolvedWall>();
  for (const wall of walls) {
    const points = [wall.start.join(","), wall.end.join(",")].sort();
    const key = `${wall.floor}:${points.join("|")}`;
    if (!map.has(key) || edits.has(wall.edgeId) || !wall.edgeId)
      map.set(key, wall);
  }
  return [...map.values()];
}
export function validateArchitecture(design: BuildingDesign, brief: Brief) {
  const plan = { design, brief };
  let drawingPoints = 0;
  for (const drawing of design.drawings || []) {
    if (drawing.floor >= brief.floors)
      throw new Error("Un dibujo CAD/BIM pertenece a una planta inexistente.");
    if (
      new Set(drawing.entities.map((e) => e.id)).size !==
      drawing.entities.length
    )
      throw new Error(
        "El dibujo contiene identificadores de entidad duplicados.",
      );
    for (const entity of drawing.entities) {
      const points = [...entity.points, ...(entity.holes || []).flat()];
      drawingPoints += points.length;
      if (
        points.some(
          ([x, z]) => x > brief.width + 0.001 || z > brief.depth + 0.001,
        )
      )
        throw new Error(
          "El dibujo supera el ancho o fondo del edificio. Ajusta unidades, giro o desplazamiento antes de guardarlo.",
        );
    }
  }
  if (drawingPoints > 60000)
    throw new Error("El proyecto admite hasta 60000 vértices CAD/BIM.");
  if (
    new Set(design.floors?.map((f) => f.floor)).size !==
    (design.floors?.length ?? 0)
  )
    throw new Error("Hay plantas geométricas duplicadas.");
  for (const f of design.floors || []) {
    if (f.floor >= brief.floors)
      throw new Error(
        "Una altura o contorno pertenece a una planta inexistente.",
      );
    if (f.boundary) {
      validateBoundary(f.boundary);
      const b = boundaryBounds(f.boundary);
      if (
        b.x + b.width > brief.width + 0.001 ||
        b.z + b.depth > brief.depth + 0.001
      )
        throw new Error(
          "El contorno de planta supera las dimensiones del edificio.",
        );
      for (const room of design.rooms.filter((r) => r.floor === f.floor))
        if (!boundaryContainsBoundary(f.boundary, roomBoundary(room)))
          throw new Error(
            `El contorno de planta dejaría fuera la sala ${room.name}.`,
          );
    }
  }
  const bases = baseWalls(plan),
    edgeIds = new Set(bases.map((w) => w.id));
  if (bases.length > 4096)
    throw new Error("El edificio supera los 4096 tramos de muro admitidos.");
  if (
    new Set(design.walls?.map((w) => w.id)).size !== (design.walls?.length ?? 0)
  )
    throw new Error("Los identificadores de muro deben ser únicos.");
  const edgeEdits = (design.walls || []).filter((w) => w.edgeId);
  if (new Set(edgeEdits.map((w) => w.edgeId)).size !== edgeEdits.length)
    throw new Error("Un muro de contorno tiene más de una edición.");
  for (const definition of design.walls || []) {
    const base = definition.edgeId
      ? bases.find((b) => b.id === definition.edgeId)
      : undefined;
    if (
      definition.edgeId &&
      (!edgeIds.has(definition.edgeId) || base?.floor !== definition.floor)
    )
      throw new Error(
        "Un muro hace referencia a un contorno eliminado. Restablece sus ediciones antes de cambiar los vértices.",
      );
    const start = base?.start ?? definition.start,
      end = base?.end ?? definition.end;
    if (
      !start ||
      !end ||
      definition.floor >= brief.floors ||
      definition.height > floorHeight(plan, definition.floor)
    )
      throw new Error("Revisa la planta, extremos o altura del muro.");
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length < 0.05) throw new Error("Un muro debe medir al menos 5 cm.");
    for (let i = 0; i <= 20; i++)
      if (
        !pointInFloor(
          plan,
          definition.floor,
          start[0] + ((end[0] - start[0]) * i) / 20,
          start[1] + ((end[1] - start[1]) * i) / 20,
        )
      )
        throw new Error("Un muro queda fuera del contorno de planta.");
    if (
      new Set(definition.openings.map((o) => o.id)).size !==
      definition.openings.length
    )
      throw new Error("Las aberturas tienen identificadores duplicados.");
    for (const o of definition.openings) {
      if (
        o.offset + o.width > length + 0.001 ||
        o.bottom + o.height > definition.height + 0.001
      )
        throw new Error("Una puerta o ventana supera los límites del muro.");
      if (
        definition.openings.some(
          (other) =>
            o.id < other.id &&
            Math.min(o.offset + o.width, other.offset + other.width) >
              Math.max(o.offset, other.offset) + 0.001 &&
            Math.min(o.bottom + o.height, other.bottom + other.height) >
              Math.max(o.bottom, other.bottom) + 0.001,
        )
      )
        throw new Error("Dos aberturas del mismo muro se solapan.");
    }
  }
}

export function wallPoint(w: ResolvedWall, distance: number): PointXZ {
  const t = distance / w.length;
  return [
    w.start[0] + (w.end[0] - w.start[0]) * t,
    w.start[1] + (w.end[1] - w.start[1]) * t,
  ];
}
export function wallAttenuation(
  w: ResolvedWall,
  distance: number,
  height: number,
  band: "2.4" | "5" | "6",
) {
  if (!w.enabled || height < 0 || height > w.height) return 0;
  const opening = w.openings.find(
    (o) =>
      distance >= o.offset &&
      distance <= o.offset + o.width &&
      height >= o.bottom &&
      height <= o.bottom + o.height,
  );
  if (opening?.open) return 0;
  const loss = opening
    ? opening.type === "window"
      ? 3
      : 4
    : (WALL_MATERIALS[w.material].loss * w.thickness) / 0.12;
  return loss * (band === "2.4" ? 0.7 : band === "6" ? 1.15 : 1);
}

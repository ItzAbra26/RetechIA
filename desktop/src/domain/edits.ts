import type { BuildingDesign, Device, Plan, ProjectEdits, Room } from "./types";
import { createPlan } from "./planner";
import {
  validateBudgetSettings,
  validateDesign,
  validateEngineeringProfile,
  validateFloorPlanReferences,
  validateProjectEdits,
  validateRFMeasurements,
  validateRFSettings,
} from "./schema";
import { estimatedPathLength, resolveLinkPath } from "./routes";
import {
  boundaryBounds,
  mapBoundary,
  roomContainsRectangle,
  validateBoundary,
} from "./geometry";
import type { PolygonBoundary } from "./types";
import { floorElevation, floorHeight } from "./architecture";
import { validateHardware } from "./catalogue";
import { validateRadios } from "./radios";

const emptyEdits = (): ProjectEdits => ({
  devicePlacements: [],
  cableRoutes: [],
});

function rebuildBase(plan: Plan, design: BuildingDesign): Plan {
  const rebuilt = createPlan(plan.brief, design, plan.source);
  return {
    ...rebuilt,
    id: plan.id,
    createdAt: plan.createdAt,
    ...(plan.observedNetwork ? { observedNetwork: plan.observedNetwork } : {}),
    ...(plan.hardware
      ? { hardware: validateHardware(plan.hardware, rebuilt) }
      : {}),
    ...(plan.radios ? { radios: validateRadios(plan.radios, rebuilt) } : {}),
    ...(plan.floorPlanReferences
      ? {
          floorPlanReferences: validateFloorPlanReferences(
            plan.floorPlanReferences,
            rebuilt.brief,
          ),
        }
      : {}),
    ...(plan.engineering
      ? { engineering: validateEngineeringProfile(plan.engineering) }
      : {}),
    ...(plan.budget ? { budget: validateBudgetSettings(plan.budget) } : {}),
    ...(plan.rf ? { rf: validateRFSettings(plan.rf) } : {}),
    ...(plan.measurements
      ? {
          measurements: validateRFMeasurements(
            plan.measurements,
            rebuilt.brief,
            rebuilt.devices,
          ),
        }
      : {}),
  };
}

function footprint(device: Device) {
  if (device.type === "computer")
    return { left: 0.625, right: 0.625, back: 0.36, front: 0.9 };
  const radius =
    device.type === "server" || device.type === "rack" ? 0.45 : 0.3;
  return { left: radius, right: radius, back: radius, front: radius };
}

function validatePositions(plan: Plan) {
  for (const device of plan.devices) {
    const room = plan.design.rooms.find((item) => item.id === device.roomId);
    if (!room) throw new Error(`No existe la sala asignada a ${device.label}.`);
    const box = footprint(device);
    if (
      !roomContainsRectangle(
        room,
        device.x - box.left,
        device.z - box.back,
        box.left + box.right,
        box.back + box.front,
      )
    )
      throw new Error(
        `${device.label} o su mobiliario quedan fuera de la sala ${room.name}.`,
      );
  }
  for (let index = 0; index < plan.devices.length; index++) {
    const a = plan.devices[index];
    for (
      let otherIndex = index + 1;
      otherIndex < plan.devices.length;
      otherIndex++
    ) {
      const b = plan.devices[otherIndex];
      if (a.floor !== b.floor) continue;
      const aa = footprint(a),
        bb = footprint(b);
      const radiusA = a.type === "server" || a.type === "rack" ? 0.5 : 0.25;
      const radiusB = b.type === "server" || b.type === "rack" ? 0.5 : 0.25;
      const centersOverlap =
        Math.hypot(a.x - b.x, a.z - b.z) < radiusA + radiusB - 1e-6;
      const footprintsOverlap =
        Math.min(a.x + aa.right, b.x + bb.right) -
          Math.max(a.x - aa.left, b.x - bb.left) >
          1e-6 &&
        Math.min(a.z + aa.front, b.z + bb.front) -
          Math.max(a.z - aa.back, b.z - bb.back) >
          1e-6;
      if (centersOverlap || footprintsOverlap)
        throw new Error(
          `${a.label} se solapa con ${b.label}. Deja espacio entre los equipos y el mobiliario.`,
        );
    }
  }
}

/** Rebuild the deterministic base, then apply only validated positions and routes. Never mutates input. */
export function applyProjectEdits(base: Plan, input: ProjectEdits): Plan {
  const rebuilt = rebuildBase(base, base.design);
  const parsed = validateProjectEdits(input, rebuilt.brief, rebuilt.design);
  const edits: ProjectEdits = {
    devicePlacements: parsed.devicePlacements,
    cableRoutes: parsed.cableRoutes.filter((route) => route.via.length > 0),
  };
  const result: Plan = {
    ...rebuilt,
    edits,
    devices: rebuilt.devices.map((device) => ({ ...device })),
    links: rebuilt.links.map((link) => ({ ...link })),
  };
  for (const placement of edits.devicePlacements) {
    const original = rebuilt.devices.find(
      (device) => device.id === placement.deviceId,
    );
    if (!original)
      throw new Error(
        `No existe el equipo ${placement.deviceId} que se intenta colocar.`,
      );
    const room = rebuilt.design.rooms.find(
      (item) => item.id === placement.roomId,
    );
    if (!room)
      throw new Error(
        `No existe la sala ${placement.roomId} que se intenta utilizar.`,
      );
    if (room.floor !== original.floor)
      throw new Error(
        `${original.label} debe permanecer en la planta ${original.floor + 1}.`,
      );
    if (original.type === "computer") {
      const originalRoom = rebuilt.design.rooms.find(
        (item) => item.id === original.roomId,
      )!;
      if (room.department !== originalRoom.department || room.type !== "office")
        throw new Error(
          `${original.label} debe permanecer en la sala de su departamento.`,
        );
    } else if (
      ["server", "router", "firewall", "switch", "rack"].includes(
        original.type,
      ) &&
      !["server", "utility"].includes(room.type)
    ) {
      throw new Error(
        `${original.label} debe estar en una sala técnica de tipo servidores o instalaciones.`,
      );
    }
    const device = result.devices.find((item) => item.id === original.id)!;
    device.x = placement.x;
    device.z = placement.z;
    device.roomId = room.id;
  }
  for (const route of parsed.cableRoutes)
    if (!result.links.some((link) => link.id === route.linkId))
      throw new Error(
        `No existe el cable ${route.linkId} que se intenta modificar.`,
      );
  validatePositions(result);
  for (const link of result.links)
    link.length = estimatedPathLength(resolveLinkPath(result, link));
  const longCableWarning =
    "Hay enlaces de cobre estimados de más de 90 m: reubicar el rack o incorporar distribución adicional/fibra.";
  result.warnings = result.warnings.filter(
    (warning) => warning !== longCableWarning,
  );
  if (result.links.some((link) => link.medium === "cat6" && link.length > 90))
    result.warnings.push(longCableWarning);
  return result;
}

export function rebuildDesign(plan: Plan, input: BuildingDesign): Plan {
  const design = validateDesign(input, plan.brief);
  const oldEdits = validateProjectEdits(
    plan.edits ?? emptyEdits(),
    plan.brief,
    plan.design,
  );
  const rebuilt = rebuildBase(plan, design);
  const translated = plan.devices
    .filter((device) => rebuilt.devices.some((item) => item.id === device.id))
    .map((device) => {
      const oldRoom = plan.design.rooms.find(
        (room) => room.id === device.roomId,
      );
      const newRoom = design.rooms.find((room) => room.id === device.roomId);
      if (!oldRoom || !newRoom)
        throw new Error(
          "La sala contiene equipos: mueve los equipos antes de eliminarla.",
        );
      return {
        deviceId: device.id,
        roomId: device.roomId,
        x: device.x + (newRoom.x - oldRoom.x),
        z: device.z + (newRoom.z - oldRoom.z),
      };
    });
  return applyProjectEdits(rebuilt, {
    ...oldEdits,
    cableRoutes: oldEdits.cableRoutes.map((route) => ({
      ...route,
      via: route.via.map(([x, y, z]) => {
        let floor = plan.brief.floors - 1;
        while (floor > 0 && y < floorElevation(plan, floor)) floor--;
        const local = y - floorElevation(plan, floor);
        if (local > floorHeight(rebuilt, floor))
          throw new Error(
            "La altura nueva dejaría un recorrido de cable fuera de la planta. Ajusta la ruta antes de reducirla.",
          );
        return [x, floorElevation(rebuilt, floor) + local, z] as [
          number,
          number,
          number,
        ];
      }),
    })),
    devicePlacements: translated,
  });
}

export function moveDevice(
  plan: Plan,
  id: string,
  x: number,
  z: number,
  roomId?: string,
): Plan {
  const device = plan.devices.find((item) => item.id === id);
  if (!device) throw new Error("No existe el equipo que se intenta mover.");
  const edits = plan.edits ?? emptyEdits();
  return applyProjectEdits(plan, {
    ...edits,
    devicePlacements: [
      ...edits.devicePlacements.filter((edit) => edit.deviceId !== id),
      { deviceId: id, roomId: roomId ?? device.roomId, x, z },
    ],
  });
}

export function updateRoom(
  plan: Plan,
  id: string,
  changes: Partial<Room>,
): Plan {
  if (!plan.design.rooms.some((room) => room.id === id))
    throw new Error("No existe la sala que se intenta modificar.");
  if (changes.id !== undefined && changes.id !== id)
    throw new Error("El identificador de una sala no se puede modificar.");
  return rebuildDesign(plan, {
    ...plan.design,
    rooms: plan.design.rooms.map((room) => {
      if (room.id !== id) return room;
      const next = { ...room, ...changes, id };
      if (room.boundary && !Object.hasOwn(changes, "boundary"))
        next.boundary = mapBoundary(room.boundary, ([x, z]) => [
          next.x + ((x - room.x) * next.width) / room.width,
          next.z + ((z - room.z) * next.depth) / room.depth,
        ]);
      return next;
    }),
  });
}

export function updateRoomBoundary(
  plan: Plan,
  id: string,
  boundary: PolygonBoundary | undefined,
): Plan {
  if (!boundary) return updateRoom(plan, id, { boundary: undefined });
  validateBoundary(boundary);
  return updateRoom(plan, id, { ...boundaryBounds(boundary), boundary });
}

export function addRoom(plan: Plan, room: Room): Plan {
  return rebuildDesign(plan, {
    ...plan.design,
    rooms: [...plan.design.rooms, room],
  });
}

export function removeRoom(plan: Plan, id: string): Plan {
  if (!plan.design.rooms.some((room) => room.id === id))
    throw new Error("No existe la sala que se intenta eliminar.");
  if (plan.devices.some((device) => device.roomId === id))
    throw new Error(
      "La sala contiene equipos: mueve los equipos antes de eliminarla.",
    );
  return rebuildDesign(plan, {
    ...plan.design,
    rooms: plan.design.rooms.filter((room) => room.id !== id),
  });
}

export function updateCableRoute(
  plan: Plan,
  id: string,
  via: [number, number, number][],
): Plan {
  if (!plan.links.some((link) => link.id === id))
    throw new Error("No existe el cable que se intenta modificar.");
  const edits = plan.edits ?? emptyEdits();
  return applyProjectEdits(plan, {
    ...edits,
    cableRoutes: [
      ...edits.cableRoutes.filter((route) => route.linkId !== id),
      ...(via.length ? [{ linkId: id, via }] : []),
    ],
  });
}

export function resetProjectEdits(plan: Plan): Plan {
  return applyProjectEdits(plan, emptyEdits());
}

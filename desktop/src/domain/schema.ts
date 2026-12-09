import { z } from "zod";
import type {
  Brief,
  BuildingDesign,
  BudgetSettings,
  Device,
  EngineeringProfile,
  FloorPlanReference,
  Plan,
  ProjectEdits,
  RFMeasurement,
  RFSettings,
} from "./types";
import { createPlan } from "./planner";
import { applyProjectEdits } from "./edits";
import { validateArchitecture, floorElevation } from "./architecture";
import { validateHardware } from "./catalogue";
import { validateRadios } from "./radios";
import { estimatedPathLength, resolveLinkPath } from './routes';
import {
  DEFAULT_BUDGET_SETTINGS,
  DEFAULT_ENGINEERING_PROFILE,
  DEFAULT_RF_SETTINGS,
} from "./profiles";
import {
  boundaryBounds,
  computerSlots,
  roomsOverlap,
  validateBoundary,
} from "./geometry";

export function ipv4(value: string): number {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(value))
    throw new Error("La dirección debe tener formato IPv4.");
  const octets = value.split(".").map(Number);
  if (octets.some((n) => n > 255))
    throw new Error("Los octetos IPv4 deben estar entre 0 y 255.");
  return octets.reduce((n, o) => n * 256 + o, 0);
}
export function ipString(value: number): string {
  return [24, 16, 8, 0].map((b) => Math.floor(value / 2 ** b) % 256).join(".");
}
export function parseNetwork(value: string) {
  const parts = value.split("/");
  if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1]))
    throw new Error("Indica una red como 192.168.10.0/24.");
  const address = ipv4(parts[0]);
  const cidr = Number(parts[1]);
  if (cidr < 8 || cidr > 30)
    throw new Error("La red base debe tener un prefijo entre /8 y /30.");
  const size = 2 ** (32 - cidr);
  if (address % size !== 0)
    throw new Error(
      "La IP de la red base no está alineada con su máscara CIDR.",
    );
  if (
    !(address >= ipv4("10.0.0.0") && address + size <= ipv4("11.0.0.0")) &&
    !(address >= ipv4("172.16.0.0") && address + size <= ipv4("172.32.0.0")) &&
    !(address >= ipv4("192.168.0.0") && address + size <= ipv4("192.169.0.0"))
  )
    throw new Error(
      "Utiliza una red privada RFC 1918 (10/8, 172.16/12 o 192.168/16).",
    );
  return { address, cidr, size, last: address + size - 1 };
}

const text = (max: number) => z.string().trim().min(1).max(max);
export const briefSchema = z.object({
  name: text(100),
  kind: z.enum(["office", "house", "hospital", "education", "industrial"]),
  description: text(12000),
  floors: z.number().int().min(1).max(6),
  width: z.number().min(12).max(80),
  depth: z.number().min(12).max(80),
  baseNetwork: text(30),
  growthPercent: z.number().int().min(0).max(100),
  wifi: z.boolean(),
  poe: z.boolean(),
  redundancy: z.boolean(),
  serverCount: z.number().int().min(0).max(12).default(2),
  accessPointsPerFloor: z.number().int().min(1).max(4).default(1),
  internetMbps: z.number().int().min(1).max(100000),
  notes: z.string().max(4000),
  departments: z
    .array(
      z.object({
        name: text(80),
        hosts: z.number().int().min(1).max(200),
        floor: z.number().int().min(0).max(5),
      }),
    )
    .min(1)
    .max(12),
});

export function validateBrief(input: unknown): Brief {
  const result = briefSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      "Revisa los datos del edificio: " +
        result.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
    );
  const b = result.data;
  if (b.departments.some((d) => d.floor >= b.floors))
    throw new Error("Hay departamentos asignados a una planta inexistente.");
  if (b.departments.reduce((n, d) => n + d.hosts, 0) > 200)
    throw new Error("Esta versión admite hasta 200 puestos por proyecto.");
  if (
    new Set(b.departments.map((d) => d.name.toLocaleLowerCase())).size !==
    b.departments.length
  )
    throw new Error("Los nombres de los departamentos deben ser únicos.");
  if (
    b.departments.some((d) =>
      ["gestión", "servidores"].includes(d.name.toLocaleLowerCase()),
    )
  )
    throw new Error(
      "Gestión y Servidores son segmentos reservados: usa otro nombre de departamento.",
    );
  parseNetwork(b.baseNetwork);
  return b;
}

const pointSchema = z.tuple([
  z.number().finite().min(0),
  z.number().finite().min(0),
]);
const ringSchema = z
  .array(pointSchema)
  .min(3)
  .max(257)
  .transform((points) =>
    points.length > 3 &&
    points[0][0] === points.at(-1)![0] &&
    points[0][1] === points.at(-1)![1]
      ? points.slice(0, -1)
      : points,
  );
export const boundarySchema = z.object({
  outer: ringSchema,
  holes: z.array(ringSchema).max(8).optional(),
});
export const designSchema = z.object({
  summary: text(5000),
  assumptions: z.array(z.string().max(1000)).max(40),
  drawings: z
    .array(
      z.object({
        id: text(100),
        name: text(200),
        format: z.enum(["DXF", "IFC"]),
        floor: z.number().int().min(0).max(5),
        sourceUnits: text(100),
        scaleToMetres: z.number().finite().positive().max(10000),
        sourceOrigin: z.tuple([z.number().finite(), z.number().finite()]),
        importedAt: z.string().datetime(),
        omitted: z.record(
          z.string().max(100),
          z.number().int().min(0).max(10000000),
        ),
        entities: z
          .array(
            z.object({
              id: text(120),
              label: text(200),
              layer: text(200),
              kind: z.enum(["line", "space", "wall", "slab", "door", "window"]),
              points: z.array(pointSchema).min(2).max(2048),
              holes: z
                .array(z.array(pointSchema).min(3).max(2048))
                .max(8)
                .optional(),
              closed: z.boolean(),
              elevation: z.number().finite(),
              height: z.number().finite().min(0).max(1000).optional(),
            }),
          )
          .max(5000),
      }),
    )
    .max(12)
    .optional(),
  floors: z
    .array(
      z.object({
        floor: z.number().int().min(0).max(5),
        height: z.number().finite().min(2.4).max(12),
        boundary: boundarySchema.optional(),
      }),
    )
    .max(6)
    .optional(),
  walls: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        edgeId: z.string().min(1).max(100).optional(),
        floor: z.number().int().min(0).max(5),
        start: pointSchema.optional(),
        end: pointSchema.optional(),
        material: z.enum([
          "drywall",
          "brick",
          "concrete",
          "glass",
          "wood",
          "metal",
        ]),
        thickness: z.number().finite().min(0.03).max(2),
        height: z.number().finite().min(0.1).max(12),
        enabled: z.boolean(),
        openings: z
          .array(
            z.object({
              id: z.string().min(1).max(100),
              type: z.enum(["door", "window"]),
              offset: z.number().finite().min(0),
              width: z.number().finite().min(0.1).max(20),
              bottom: z.number().finite().min(0),
              height: z.number().finite().min(0.1).max(12),
              open: z.boolean(),
            }),
          )
          .max(40),
      }),
    )
    .max(1024)
    .optional(),
  rooms: z
    .array(
      z.object({
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
        name: text(100),
        type: z.enum(["office", "server", "meeting", "reception", "utility"]),
        floor: z.number().int().min(0).max(5),
        x: z.number().finite().min(0),
        z: z.number().finite().min(0),
        width: z.number().finite().min(2.5),
        depth: z.number().finite().min(2.5),
        department: z.string().max(80).optional(),
        boundary: boundarySchema.optional(),
      }),
    )
    .min(1)
    .max(80),
});
export function validateDesign(input: unknown, brief: Brief): BuildingDesign {
  const result = designSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      "La distribución recibida no tiene un formato válido: " +
        result.error.issues
          .map((i) => i.path.join(".") + ": " + i.message)
          .join("; "),
    );
  const design = result.data;
  validateArchitecture(design, brief);
  if (new Set(design.rooms.map((r) => r.id)).size !== design.rooms.length)
    throw new Error(
      "La distribución contiene identificadores de salas duplicados.",
    );
  for (const r of design.rooms) {
    if (r.boundary) {
      validateBoundary(r.boundary);
      const bounds = boundaryBounds(r.boundary);
      if (
        (["x", "z", "width", "depth"] as const).some(
          (key) => Math.abs(bounds[key] - r[key]) > 0.001,
        )
      )
        throw new Error(
          `El contorno de ${r.name} no coincide con sus límites.`,
        );
    }
    if (
      r.floor >= brief.floors ||
      r.x + r.width > brief.width + 0.001 ||
      r.z + r.depth > brief.depth + 0.001
    )
      throw new Error(`La sala ${r.name} queda fuera del edificio.`);
    if (
      r.department &&
      !brief.departments.some(
        (d) => d.name === r.department && d.floor === r.floor,
      )
    )
      throw new Error(
        `La sala ${r.name} no coincide con el departamento o planta solicitado.`,
      );
    if (r.department && r.type !== "office")
      throw new Error(
        `El espacio de ${r.department} debe tener tipo office para alojar sus puestos.`,
      );
    for (const other of design.rooms)
      if (
        r.id < other.id &&
        r.floor === other.floor &&
        (r.boundary || other.boundary
          ? roomsOverlap(r, other)
          : Math.min(r.x + r.width, other.x + other.width) -
              Math.max(r.x, other.x) >
              0.01 &&
            Math.min(r.z + r.depth, other.z + other.depth) -
              Math.max(r.z, other.z) >
              0.01)
      )
        throw new Error(`Las salas ${r.name} y ${other.name} se solapan.`);
  }
  for (let floor = 0; floor < brief.floors; floor++)
    if (
      !design.rooms.some(
        (r) =>
          r.floor === floor && (r.type === "server" || r.type === "utility"),
      )
    )
      throw new Error(`Falta una sala técnica en la planta ${floor + 1}.`);
  if (
    brief.serverCount > 0 &&
    !design.rooms.some((r) => r.floor === 0 && r.type === "server")
  )
    throw new Error("La planta 1 necesita una sala de servidores.");
  for (const dep of brief.departments) {
    const rooms = design.rooms.filter(
      (r) => r.department === dep.name && r.floor === dep.floor,
    );
    if (rooms.length !== 1)
      throw new Error(
        `Debe haber exactamente una sala para ${dep.name} en la planta ${dep.floor + 1}.`,
      );
    const r = rooms[0];
    const capacity = r.boundary
      ? computerSlots(r).length
      : Math.floor((r.width - 1) / 1.5) * Math.floor((r.depth - 1) / 1.9);
    if (capacity < dep.hosts)
      throw new Error(
        `La sala de ${dep.name} es demasiado pequeña para ${dep.hosts} puestos. Amplía sus dimensiones o reduce los puestos.`,
      );
  }
  return design;
}

const floorPlanReferenceSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (name) =>
          !/[\\/:\u0000-\u001f]/.test(name) &&
          name !== "." &&
          name !== ".." &&
          !/\.svgz?[. ]*$/i.test(name),
        "El nombre del plano debe ser un archivo, sin rutas ni formato SVG.",
      ),
    floor: z.number().int().min(0).max(5),
    width: z.number().int().min(64).max(2400),
    height: z.number().int().min(64).max(2400),
    page: z.number().int().min(1).max(1000).optional(),
    reference: z.string().max(500),
    assetId: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .optional(),
    transform: z
      .object({
        x: z.number().finite().min(-2000).max(2000),
        z: z.number().finite().min(-2000).max(2000),
        width: z.number().finite().min(0.01).max(2000),
        depth: z.number().finite().min(0.01).max(2000),
        rotation: z.number().finite().min(-360).max(360),
        calibration: z
          .object({
            pixelA: pointSchema,
            pixelB: pointSchema,
            distanceM: z.number().finite().min(0.01).max(10000),
          })
          .optional(),
      })
      .optional(),
  })
  .refine(
    (ref) => ref.width * ref.height <= 4_000_000,
    "La imagen de referencia supera los cuatro millones de píxeles.",
  )
  .refine(
    (ref) =>
      !ref.transform?.calibration ||
      [
        ref.transform.calibration.pixelA,
        ref.transform.calibration.pixelB,
      ].every(([x, z]) => x <= ref.width && z <= ref.height),
    "Los puntos de calibración deben estar dentro de la imagen.",
  );

const floorPlanReferencesSchema = z.array(floorPlanReferenceSchema).max(6);

/** Only source metadata survives persistence; raster bytes and unknown fields are discarded. */
export function validateFloorPlanReferences(
  input: unknown,
  brief: Brief,
): FloorPlanReference[] {
  if (input === undefined) return [];
  const parsed = floorPlanReferencesSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(
      "Las referencias de planos no son válidas: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  }
  const refs = parsed.data;
  if (refs.some((ref) => ref.floor >= brief.floors))
    throw new Error("Un plano está asignado a una planta inexistente.");
  if (new Set(refs.map((ref) => ref.floor)).size !== refs.length)
    throw new Error("Solo se admite un plano de referencia por planta.");
  if (new Set(refs.map((ref) => ref.id)).size !== refs.length)
    throw new Error(
      "Los identificadores de los planos de referencia deben ser únicos.",
    );
  return refs;
}

const engineeringProfileSchema = z.object({
  accessCopperPorts: z.number().int().min(1).max(192),
  accessFiberPorts: z.number().int().min(0).max(128),
  coreCopperPorts: z.number().int().min(0).max(192),
  coreFiberPorts: z.number().int().min(0).max(128),
  accessPoeBudgetWatts: z.number().min(0).max(5000),
  apWatts: z.number().min(1).max(100),
  rackUnits: z.number().int().min(1).max(60),
  serverRackUnits: z.number().int().min(1).max(20),
});

const budgetSettingsSchema = z.object({
  currency: z.enum(["EUR", "USD", "GBP"]),
  unitPrices: z
    .record(
      z
        .string()
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/)
        .refine(
          (key) => !["constructor", "prototype", "__proto__"].includes(key),
        ),
      z.number().min(0).max(1_000_000_000),
    )
    .refine(
      (prices) => Object.keys(prices).length <= 500,
      "Se admiten hasta quinientos precios unitarios.",
    ),
  laborHours: z.number().min(0).max(100000),
  laborRate: z.number().min(0).max(100000),
  taxPercent: z.number().min(0).max(100),
  contingencyPercent: z.number().min(0).max(100),
  notes: z.string().max(4000),
});

export function validateEngineeringProfile(
  input?: unknown,
): EngineeringProfile {
  const parsed = engineeringProfileSchema.safeParse(
    input === undefined ? DEFAULT_ENGINEERING_PROFILE : input,
  );
  if (!parsed.success)
    throw new Error(
      "Revisa el perfil técnico: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  return parsed.data;
}

export function validateBudgetSettings(input?: unknown): BudgetSettings {
  const prices =
    input && typeof input === "object" && "unitPrices" in input
      ? input.unitPrices
      : undefined;
  if (
    prices &&
    typeof prices === "object" &&
    Object.keys(prices).some((key) =>
      ["__proto__", "constructor", "prototype"].includes(key),
    )
  )
    throw new Error(
      "Revisa el presupuesto: hay nombres de precios reservados que no se pueden utilizar.",
    );
  const parsed = budgetSettingsSchema.safeParse(
    input === undefined ? DEFAULT_BUDGET_SETTINGS : input,
  );
  if (!parsed.success)
    throw new Error(
      "Revisa el presupuesto: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  return parsed.data;
}

const editId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const cablePointSchema = z.tuple([z.number(), z.number(), z.number()]);
const projectEditsSchema = z.object({
  devicePlacements: z
    .array(
      z.object({
        deviceId: editId,
        roomId: editId,
        x: z.number(),
        z: z.number(),
      }),
    )
    .max(400),
  cableRoutes: z
    .array(z.object({ linkId: editId, via: z.array(cablePointSchema).max(32) }))
    .max(1000),
});

export function validateProjectEdits(
  input: unknown,
  brief: Brief,
  design?: BuildingDesign,
): ProjectEdits {
  const parsed = projectEditsSchema.safeParse(input);
  if (!parsed.success)
    throw new Error(
      "Las ediciones del proyecto no son válidas: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  const edits = parsed.data;
  if (
    new Set(edits.devicePlacements.map((edit) => edit.deviceId)).size !==
    edits.devicePlacements.length
  )
    throw new Error(
      "Un equipo tiene varias posiciones editadas; conserva una sola posición por equipo.",
    );
  if (
    new Set(edits.cableRoutes.map((edit) => edit.linkId)).size !==
    edits.cableRoutes.length
  )
    throw new Error(
      "Un cable tiene varias rutas editadas; conserva una sola ruta por cable.",
    );
  for (const edit of edits.devicePlacements)
    if (
      edit.x < 0 ||
      edit.x > brief.width ||
      edit.z < 0 ||
      edit.z > brief.depth
    )
      throw new Error(
        "La posición editada de un equipo queda fuera del edificio.",
      );
  for (const route of edits.cableRoutes) {
    for (const point of route.via)
      if (
        point[0] < 0 ||
        point[0] > brief.width ||
        point[2] < 0 ||
        point[2] > brief.depth ||
        point[1] < 0 ||
        point[1] >
          (design
            ? floorElevation({ design }, brief.floors)
            : brief.floors * 3.6)
      )
        throw new Error(
          "La ruta editada del cable queda fuera del volumen del edificio.",
        );
    for (let index = 1; index < route.via.length; index++)
      if (
        route.via[index].filter(
          (value, axis) => Math.abs(value - route.via[index - 1][axis]) > 1e-6,
        ).length > 1
      )
        throw new Error(
          "El cableado debe seguir tramos rectilíneos; añade una esquina en lugar de un tramo diagonal.",
        );
  }
  return edits;
}

const rfSettingsSchema = z.object({
  band: z.enum(["2.4", "5", "6"]),
  txPowerDbm: z.number().min(-10).max(40),
  pathLossExponent: z.number().min(1).max(6),
  wallLossDb: z.number().min(0).max(40),
  floorLossDb: z.number().min(0).max(60),
  receiverHeight: z.number().min(0.2).max(3.5),
  apHeight: z.number().min(0.2).max(3.5),
  targetDbm: z.number().min(-100).max(-30),
  gridStep: z.number().min(0.5).max(10),
  calibrationOffsetDb: z.number().min(-30).max(30),
});

const rfMeasurementSchema = z.object({
  id: z.string().uuid(),
  floor: z.number().int().min(0).max(5),
  x: z.number().min(0),
  z: z.number().min(0),
  rssiDbm: z.number().min(-140).max(-10),
  apId: editId,
  band: z.enum(["2.4", "5", "6"]),
  apX: z.number().min(0),
  apZ: z.number().min(0),
  apFloor: z.number().int().min(0).max(5),
  source: z.string().max(200),
  measuredAt: z.string().datetime({ offset: true }).optional(),
});
const rfMeasurementsSchema = z.array(rfMeasurementSchema).max(10000);

export function validateRFSettings(input?: unknown): RFSettings {
  const parsed = rfSettingsSchema.safeParse(
    input === undefined ? DEFAULT_RF_SETTINGS : input,
  );
  if (!parsed.success)
    throw new Error(
      "Revisa los parámetros RF: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  return parsed.data;
}

export function validateRFMeasurements(
  input: unknown,
  brief: Brief,
  devices?: Device[],
): RFMeasurement[] {
  if (input === undefined) return [];
  const parsed = rfMeasurementsSchema.safeParse(input);
  if (!parsed.success)
    throw new Error(
      "Las mediciones RF no son válidas: " +
        parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
    );
  const measurements = parsed.data;
  if (
    new Set(measurements.map((measurement) => measurement.id)).size !==
    measurements.length
  )
    throw new Error("Las mediciones RF deben tener identificadores únicos.");
  const aps = devices
    ? new Set(
        devices
          .filter((device) => device.type === "ap")
          .map((device) => device.id),
      )
    : undefined;
  for (const measurement of measurements) {
    if (
      measurement.floor >= brief.floors ||
      measurement.apFloor >= brief.floors ||
      measurement.x > brief.width ||
      measurement.apX > brief.width ||
      measurement.z > brief.depth ||
      measurement.apZ > brief.depth
    )
      throw new Error(
        "Una medición RF o la posición registrada de su AP quedan fuera del edificio.",
      );
    if (aps && !aps.has(measurement.apId))
      throw new Error(
        `La medición RF hace referencia a un AP inexistente: ${measurement.apId}.`,
      );
  }
  return measurements;
}

export const validateMeasurements = validateRFMeasurements;

export const hardwareModelSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  manufacturer: text(100),
  model: text(100),
  types: z
    .array(
      z.enum([
        "router",
        "firewall",
        "switch",
        "server",
        "computer",
        "ap",
        "rack",
        "printer",
      ]),
    )
    .min(1)
    .max(8),
  source: z
    .string()
    .max(1000)
    .refine((s) => !s || /^https:\/\/[^\s]+$/.test(s)),
  verifiedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dimensionsMm: z.tuple([
    z.number().positive().max(10000),
    z.number().positive().max(10000),
    z.number().positive().max(10000),
  ]),
  maxWatts: z.number().min(0).max(100000),
  rackUnits: z.number().min(0).max(100),
  rackCapacity: z.number().min(0).max(100).optional(),
  poeBudgetWatts: z.number().min(0).max(10000),
  ports: z
    .array(
      z.object({
        connector: z.enum(["RJ45", "SFP", "SFP+", "QSFP+"]),
        count: z.number().int().min(1).max(1024),
        speedsGbps: z.array(z.number().positive().max(800)).min(1).max(12),
        poe: z.enum(["af", "at", "bt"]).optional(),
        wattsPerPort: z.number().min(0).max(100).optional(),
      }),
    )
    .max(20),
  wifi: z
    .object({
      bands: z
        .array(z.enum(["2.4", "5", "6"]))
        .min(1)
        .max(3),
      gainDbi: z.number().min(-10).max(40),
      maxTxDbm: z.number().min(0).max(40),
      streams: z.number().int().min(1).max(16),
      maxWidthMHz: z.number().int().min(20).max(320),
    })
    .optional(),
  notes: z.string().max(3000),
});
export const hardwareSelectionSchema = z.object({
  assignments: z
    .array(z.object({ deviceId: text(100), modelId: text(80) }))
    .max(400),
  optics: z.array(z.object({ linkId: text(100), modelId: text(80) })).max(1000),
  customModels: z.array(hardwareModelSchema).max(200),
});
export const radioProfilesSchema = z
  .array(
    z.object({
      apId: text(100),
      band: z.enum(["2.4", "5", "6"]),
      channel: z.number().int().min(1).max(233),
      widthMHz: z.union([
        z.literal(20),
        z.literal(40),
        z.literal(80),
        z.literal(160),
        z.literal(320),
      ]),
      powerDbm: z.number().finite().min(-10).max(40),
      gainDbi: z.number().finite().min(-10).max(40),
      heightM: z.number().finite().min(0.1).max(12),
      azimuthDeg: z.number().finite().min(0).max(360),
      beamwidthDeg: z.number().finite().min(10).max(360),
      activeClients: z.number().int().min(0).max(1000),
      mbpsPerClient: z.number().finite().min(0.1).max(1000),
      noiseFloorDbm: z.number().finite().min(-120).max(-20),
      enabled: z.boolean(),
    }),
  )
  .max(192);
const snmpInventorySchema = z.object({
  sysName: z.string().max(200),
  sysDescr: z.string().max(2000),
  interfaces: z
    .array(
      z.object({
        index: z.number().int().min(0),
        name: z.string().max(200),
        status: z.number().int().min(0).max(10),
        speedMbps: z.number().finite().min(0),
      }),
    )
    .max(256),
  vlans: z
    .array(
      z.object({
        id: z.number().int().min(0).max(4095),
        name: z.string().max(200),
        ports: z.array(z.number().int().min(1)).max(4096),
        untagged: z.array(z.number().int().min(1)).max(4096),
      }),
    )
    .max(256),
  neighbors: z
    .array(
      z.object({
        protocol: z.enum(["LLDP", "CDP"]),
        localPort: z.string().max(200),
        remoteName: z.string().max(200),
        remotePort: z.string().max(200),
      }),
    )
    .max(512),
  notes: z.array(z.string().max(300)).max(40),
  observedAt: z.string().datetime(),
  source: z.string().max(200),
});
export const networkInventorySchema = z.object({
  scans: z
    .array(
      z.object({
        id: text(100),
        cidr: text(100),
        ports: z.array(z.number().int().min(1).max(65535)).max(12),
        startedAt: z.string().datetime(),
        finishedAt: z.string().datetime(),
        addresses: z.number().int().min(1).max(256),
        responding: z.number().int().min(0).max(256),
      }),
    )
    .max(100),
  hosts: z
    .array(
      z.object({
        id: text(100),
        scanId: text(100),
        ip: z
          .string()
          .max(15)
          .refine((ip) => {
            try {
              ipv4(ip);
              return true;
            } catch {
              return false;
            }
          }),
        hostname: z.string().max(253).optional(),
        mac: z
          .string()
          .regex(/^[A-Fa-f0-9]{2}(:[A-Fa-f0-9]{2}){5}$/)
          .optional(),
        interface: z.string().max(200).optional(),
        ports: z
          .array(
            z.object({
              port: z.number().int().min(1).max(65535),
              state: z.enum(["open", "refused"]),
            }),
          )
          .max(12),
        observedAt: z.string().datetime(),
        source: z.string().max(300),
        deviceId: text(100).optional(),
        snmp: snmpInventorySchema.optional(),
      }),
    )
    .max(1024),
});
const planShape = z.object({
  version: z.literal(1),
  id: text(100),
  createdAt: z.string().datetime(),
  source: z.enum(["ai", "local"]),
  brief: briefSchema,
  design: designSchema,
  subnets: z.array(z.unknown()),
  devices: z.array(z.unknown()).max(400),
  links: z.array(z.unknown()).max(1000),
  warnings: z.array(z.string()).max(200),
  floorPlanReferences: floorPlanReferencesSchema.optional(),
  edits: projectEditsSchema.optional(),
  engineering: engineeringProfileSchema.optional(),
  budget: budgetSettingsSchema.optional(),
  rf: rfSettingsSchema.optional(),
  measurements: rfMeasurementsSchema.optional(),
  hardware: hardwareSelectionSchema.optional(),
  radios: radioProfilesSchema.optional(),
  observedNetwork: networkInventorySchema.optional(),
});
// Only brief and design are trusted on import. Network inventory and links must be rebuilt by the planner.
export function validatePlan(input: unknown): Plan {
  const parsed = planShape.safeParse(input);
  if (!parsed.success)
    throw new Error(
      "El archivo no es un proyecto ReTech.IA válido o usa otra versión.",
    );
  const brief = validateBrief(parsed.data.brief);
  const design = validateDesign(parsed.data.design, brief);
  const floorPlanReferences = validateFloorPlanReferences(
    parsed.data.floorPlanReferences,
    brief,
  );
  const rebuilt = createPlan(brief, design, parsed.data.source);
  const plan: Plan = {
    ...rebuilt,
    id: parsed.data.id,
    createdAt: parsed.data.createdAt,
    ...(parsed.data.floorPlanReferences ? { floorPlanReferences } : {}),
    ...(parsed.data.engineering
      ? { engineering: validateEngineeringProfile(parsed.data.engineering) }
      : {}),
    ...(parsed.data.budget
      ? { budget: validateBudgetSettings(parsed.data.budget) }
      : {}),
    ...(parsed.data.rf ? { rf: validateRFSettings(parsed.data.rf) } : {}),
    ...(parsed.data.measurements
      ? {
          measurements: validateRFMeasurements(
            parsed.data.measurements,
            brief,
            rebuilt.devices,
          ),
        }
      : {}),
  };
  if (parsed.data.hardware)
    plan.hardware = validateHardware(parsed.data.hardware, plan);
  if (parsed.data.radios)
    plan.radios = validateRadios(parsed.data.radios, plan);
  if (parsed.data.observedNetwork) {
    const network = parsed.data.observedNetwork;
    if (
      new Set(network.hosts.map((h) => h.id)).size !== network.hosts.length ||
      new Set(network.hosts.map((h) => h.ip)).size !== network.hosts.length ||
      network.hosts.some(
        (h) =>
          !network.scans.some((s) => s.id === h.scanId) ||
          (h.deviceId && !plan.devices.some((d) => d.id === h.deviceId)),
      )
    )
      throw new Error(
        "Las asociaciones o referencias del inventario observado no son válidas.",
      );
    plan.observedNetwork = network;
  }
  if (new TextEncoder().encode(JSON.stringify(plan)).byteLength > 20_000_000)
    throw new Error(
      "El proyecto supera 20 MB. Reduce dibujos o historial de observaciones.",
    );
  if(parsed.data.edits)return applyProjectEdits(plan,parsed.data.edits);
  for(const link of plan.links)link.length=estimatedPathLength(resolveLinkPath(plan,link));
  return plan;
}

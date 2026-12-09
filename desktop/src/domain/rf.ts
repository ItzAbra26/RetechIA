import type {
  APRadioProfile,
  Device,
  Plan,
  RFMeasurement,
  RFSettings,
} from "./types";
import { validateRFMeasurements, validateRFSettings } from "./schema";
import {
  floorElevation,
  resolveWalls,
  wallAttenuation,
  pointInFloor,
} from "./architecture";
import type { ResolvedWall } from "./architecture";

import { frequencyMHz, radioFor, spectralOverlap } from "./radios";
import { modelFor } from "./catalogue";

const EPSILON = 1e-7;
type Location = { floor: number; x: number; z: number };
type Context = {
  plan: Plan;
  settings: RFSettings;
  walls: ResolvedWall[];
  radios?: Map<string, APRadioProfile>;
};
function apRadio(context: Context, ap: Device) {
  context.radios ??= new Map();
  let r = context.radios.get(ap.id);
  if (!r) {
    r = radioFor(context.plan, ap.id, context.settings);
    context.radios.set(ap.id, r);
  }
  return r;
}
const wallCache = new WeakMap<Plan["design"], ResolvedWall[]>();
function mergedWalls(plan: Plan) {
  let walls = wallCache.get(plan.design);
  if (!walls) {
    walls = resolveWalls(plan);
    wallCache.set(plan.design, walls);
  }
  return walls;
}

export function rfSettingsFor(plan: Plan): RFSettings {
  return validateRFSettings(plan.rf);
}

function validatePoint(plan: Plan, point: Location) {
  if (
    !Number.isInteger(point.floor) ||
    point.floor < 0 ||
    point.floor >= plan.brief.floors ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.z) ||
    point.x < 0 ||
    point.x > plan.brief.width ||
    point.z < 0 ||
    point.z > plan.brief.depth
  )
    throw new Error(
      "El punto RF debe estar dentro de una planta válida del edificio.",
    );
}

/** Trace wall geometry at ray height; coincident surfaces are charged once. */
function wallLoss(context: Context, ap: Device, point: Location): number {
  const dx = point.x - ap.x,
    dz = point.z - ap.z;
  const apY =
    floorElevation(context.plan, ap.floor) + apRadio(context, ap).heightM;
  const receiverY =
    floorElevation(context.plan, point.floor) + context.settings.receiverHeight;
  const hits = new Map<string, number>();
  for (const wall of context.walls) {
    if (!wall.enabled) continue;
    const wx = wall.end[0] - wall.start[0],
      wz = wall.end[1] - wall.start[1],
      den = dx * wz - dz * wx;
    if (Math.abs(den) < EPSILON) continue;
    const vx = wall.start[0] - ap.x,
      vz = wall.start[1] - ap.z,
      t = (vx * wz - vz * wx) / den,
      u = (vx * dz - vz * dx) / den;
    if (t <= EPSILON || t >= 1 - EPSILON || u < -EPSILON || u > 1 + EPSILON)
      continue;
    const y =
      apY + t * (receiverY - apY) - floorElevation(context.plan, wall.floor);
    const loss = wallAttenuation(
      wall,
      Math.max(0, Math.min(wall.length, u * wall.length)),
      y,
      context.settings.band,
    );
    const key = t.toFixed(7);
    hits.set(key, Math.max(hits.get(key) || 0, loss));
  }
  return (
    ([...hits.values()].reduce((a, b) => a + b, 0) *
      context.settings.wallLossDb) /
    6
  );
}

function signal(context: Context, ap: Device, point: Location): number {
  const s = context.settings,
    radio = apRadio(context, ap);
  if (!radio.enabled) return -140;
  const distance = Math.max(
    1,
    Math.hypot(
      point.x - ap.x,
      point.z - ap.z,
      floorElevation(context.plan, point.floor) -
        floorElevation(context.plan, ap.floor) +
        s.receiverHeight -
        radio.heightM,
    ),
  );
  const frequency = frequencyMHz(radio.band, radio.channel);
  const referenceLoss = 20 * Math.log10(frequency) - 27.55;
  const loss =
    referenceLoss +
    10 * s.pathLossExponent * Math.log10(distance) +
    wallLoss(context, ap, point) +
    Math.abs(point.floor - ap.floor) * s.floorLossDb;
  const angle = (Math.atan2(point.z - ap.z, point.x - ap.x) * 180) / Math.PI;
  const delta = Math.abs(((angle - radio.azimuthDeg + 540) % 360) - 180);
  const antennaLoss =
    radio.beamwidthDeg >= 360
      ? 0
      : Math.min(30, 12 * (delta / radio.beamwidthDeg) ** 2);
  return Math.max(
    -140,
    Math.min(
      -10,
      radio.powerDbm +
        radio.gainDbi -
        antennaLoss -
        loss +
        s.calibrationOffsetDb,
    ),
  );
}

export function predictSignal(
  plan: Plan,
  apId: string,
  point: Location,
  settings?: RFSettings,
): number {
  validatePoint(plan, point);
  const ap = plan.devices.find(
    (device) => device.id === apId && device.type === "ap",
  );
  if (!ap) throw new Error("No existe el AP utilizado para la predicción RF.");
  const context = {
    plan,
    settings: settings ? validateRFSettings(settings) : rfSettingsFor(plan),
    walls: mergedWalls(plan),
  };
  return signal(context, ap, point);
}

/** Reuse the geometry and radio profiles during bounded placement optimisation. */
export function signalEvaluator(plan: Plan) {
  const context: Context = {
    plan,
    settings: rfSettingsFor(plan),
    walls: mergedWalls(plan),
  };
  return (ap: Device, point: Location) => signal(context, ap, point);
}

export interface CoverageCell {
  x: number;
  z: number;
  width: number;
  depth: number;
  rssiDbm: number;
  apId: string | null;
  sinrDb?: number;
  capacityMbps?: number;
  demandMbps?: number;
}
export interface CoveragePrediction {
  cells: CoverageCell[];
  coveragePercent: number | null;
  step: number;
  settings: RFSettings;
  apCount: number;
  capacitySatisfiedPercent?: number | null;
}

export function predictCoverage(plan: Plan, floor: number): CoveragePrediction {
  validatePoint(plan, { floor, x: 0, z: 0 });
  const settings = rfSettingsFor(plan),
    aps = plan.devices.filter(
      (device) =>
        device.type === "ap" && radioFor(plan, device.id, settings).enabled,
    );
  const step = Math.max(
    0.5,
    settings.gridStep,
    plan.brief.width / 50,
    plan.brief.depth / 50,
  );
  const columns = Math.min(50, Math.ceil(plan.brief.width / step - EPSILON));
  const rows = Math.min(50, Math.ceil(plan.brief.depth / step - EPSILON));
  const context = { plan, settings, walls: mergedWalls(plan) };
  const cells: CoverageCell[] = [];
  let coveredArea = 0,
    sampledArea = 0,
    capacityArea = 0;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const x = column * step,
        z = row * step;
      const width = column === columns - 1 ? plan.brief.width - x : step;
      const depth = row === rows - 1 ? plan.brief.depth - z : step;
      const point = { floor, x: x + width / 2, z: z + depth / 2 };
      if (!pointInFloor(plan, floor, point.x, point.z)) continue;
      sampledArea += width * depth;
      let rssiDbm = -140,
        apId: string | null = null;
      const signals = new Map<string, number>();
      for (const ap of aps) {
        const value = signal(context, ap, point);
        signals.set(ap.id, value);
        if (apId === null || value > rssiDbm) {
          rssiDbm = value;
          apId = ap.id;
        }
      }
      let sinrDb: number | undefined,
        capacityMbps: number | undefined,
        demandMbps: number | undefined;
      if (apId) {
        const ap = aps.find((a) => a.id === apId)!,
          r = apRadio(context, ap),
          noise =
            10 ** ((r.noiseFloorDbm + 10 * Math.log10(r.widthMHz / 20)) / 10);
        let interference = noise;
        for (const other of aps)
          if (other.id !== apId)
            interference +=
              10 ** (signals.get(other.id)! / 10) *
              spectralOverlap(r, apRadio(context, other));
        sinrDb = rssiDbm - 10 * Math.log10(interference);
        const streams = modelFor(plan, apId)?.wifi?.streams ?? 2;
        capacityMbps = Math.min(
          1000,
          Math.max(
            0,
            0.45 *
              r.widthMHz *
              streams *
              Math.min(10, Math.log2(1 + 10 ** (sinrDb / 10))),
          ),
        );
        demandMbps = r.activeClients * r.mbpsPerClient;
        if (capacityMbps >= demandMbps && rssiDbm >= settings.targetDbm)
          capacityArea += width * depth;
      }
      cells.push({
        x,
        z,
        width,
        depth,
        rssiDbm,
        apId,
        sinrDb,
        capacityMbps,
        demandMbps,
      });
      if (apId !== null && rssiDbm >= settings.targetDbm)
        coveredArea += width * depth;
    }
  return {
    cells,
    coveragePercent: aps.length
      ? Math.max(
          0,
          Math.min(100, (100 * coveredArea) / Math.max(0.001, sampledArea)),
        )
      : null,
    step,
    settings,
    apCount: aps.length,
    capacitySatisfiedPercent: aps.length
      ? (100 * capacityArea) / Math.max(0.001, sampledArea)
      : null,
  };
}

function current(
  measurement: RFMeasurement,
  aps: Map<string, Device>,
  band: RFSettings["band"],
): boolean {
  const ap = aps.get(measurement.apId);
  return Boolean(
    ap &&
    measurement.band === band &&
    ap.floor === measurement.apFloor &&
    Math.abs(ap.x - measurement.apX) <= 1e-6 &&
    Math.abs(ap.z - measurement.apZ) <= 1e-6,
  );
}

export function measurementIsCurrent(
  measurement: RFMeasurement,
  plan: Plan,
): boolean {
  const aps = new Map(
    plan.devices
      .filter((device) => device.type === "ap")
      .map((device) => [device.id, device]),
  );
  return current(measurement, aps, rfSettingsFor(plan).band);
}

function validRows(plan: Plan, settings: RFSettings): RFMeasurement[] {
  const aps = new Map(
    plan.devices
      .filter((device) => device.type === "ap")
      .map((device) => [device.id, device]),
  );
  return (plan.measurements ?? []).filter((measurement) =>
    current(measurement, aps, settings.band),
  );
}

function errors(
  plan: Plan,
  rows: RFMeasurement[],
  settings: RFSettings,
): { mae: number | null; rmse: number | null } {
  if (!rows.length) return { mae: null, rmse: null };
  const context = { plan, settings, walls: mergedWalls(plan) };
  const aps = new Map(
    plan.devices
      .filter((device) => device.type === "ap")
      .map((device) => [device.id, device]),
  );
  let absolute = 0,
    squared = 0;
  for (const row of rows) {
    const error = row.rssiDbm - signal(context, aps.get(row.apId)!, row);
    absolute += Math.abs(error);
    squared += error * error;
  }
  return {
    mae: absolute / rows.length,
    rmse: Math.sqrt(squared / rows.length),
  };
}

export function measurementComparison(plan: Plan): {
  validCount: number;
  staleCount: number;
  mae: number | null;
  rmse: number | null;
} {
  const settings = rfSettingsFor(plan),
    rows = validRows(plan, settings);
  return {
    validCount: rows.length,
    staleCount: (plan.measurements?.length ?? 0) - rows.length,
    ...errors(plan, rows, settings),
  };
}

export function calibrateRF(plan: Plan): {
  settings: RFSettings;
  trainingCount: number;
  validationCount: number;
  maeBefore: number | null;
  maeAfter: number | null;
  offsetDb: number;
} {
  const before = rfSettingsFor(plan);
  const rows = validRows(plan, before).sort((a, b) =>
    a.id.localeCompare(b.id, "en"),
  );
  if (rows.length < 5)
    throw new Error(
      "Para calibrar se necesitan al menos cinco mediciones vigentes de la banda seleccionada y los AP en su posición registrada.",
    );
  const training = rows.filter((_, index) => index % 5 !== 4),
    validation = rows.filter((_, index) => index % 5 === 4);
  const uncalibrated = { ...before, calibrationOffsetDb: 0 };
  const context = { plan, settings: uncalibrated, walls: mergedWalls(plan) };
  const aps = new Map(
    plan.devices
      .filter((device) => device.type === "ap")
      .map((device) => [device.id, device]),
  );
  const residuals = training
    .map((row) => row.rssiDbm - signal(context, aps.get(row.apId)!, row))
    .sort((a, b) => a - b);
  const middle = Math.floor(residuals.length / 2);
  const median =
    residuals.length % 2
      ? residuals[middle]
      : (residuals[middle - 1] + residuals[middle]) / 2;
  const offsetDb = Math.max(-30, Math.min(30, median));
  const settings = { ...before, calibrationOffsetDb: offsetDb };
  return {
    settings,
    trainingCount: training.length,
    validationCount: validation.length,
    maeBefore: errors(plan, validation, before).mae,
    maeAfter: errors(plan, validation, settings).mae,
    offsetDb,
  };
}

type CsvRow = { line: number; cells: string[] };
function csvError(line: number, message: string): never {
  throw new Error(`CSV línea ${line}: ${message}`);
}

function delimiterFor(text: string): string {
  let quoted = false,
    commas = 0,
    semicolons = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') index++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (char === ",") commas++;
      else if (char === ";") semicolons++;
      else if ((char === "\n" || char === "\r") && (commas || semicolons))
        break;
    }
  }
  if (commas && semicolons)
    csvError(1, "la cabecera mezcla comas y punto y coma.");
  if (!commas && !semicolons)
    csvError(
      1,
      "utiliza una cabecera x,z,floor,rssi,apId con comas o punto y coma.",
    );
  return semicolons ? ";" : ",";
}

function readCsv(text: string, delimiter: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [],
    cell = "",
    quoted = false,
    afterQuote = false,
    line = 1,
    rowLine = 1;
  const finish = () => {
    cells.push(cell);
    if (!(cells.length === 1 && cells[0].trim() === ""))
      rows.push({ line: rowLine, cells });
    if (rows.length > 10001)
      csvError(rowLine, "se admiten hasta 10 000 mediciones por importación.");
    cells = [];
    cell = "";
    afterQuote = false;
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else if (char === "\r" || char === "\n") {
        cell += "\n";
        if (char === "\r" && text[index + 1] === "\n") index++;
        line++;
      } else cell += char;
    } else if (char === delimiter) {
      cells.push(cell);
      cell = "";
      afterQuote = false;
    } else if (char === "\r" || char === "\n") {
      finish();
      if (char === "\r" && text[index + 1] === "\n") index++;
      line++;
      rowLine = line;
    } else if (char === '"') {
      if (cell.trim() || afterQuote)
        csvError(rowLine, "las comillas deben envolver el campo completo.");
      quoted = true;
      cell = "";
    } else if (afterQuote) {
      if (!/[ \t]/.test(char))
        csvError(rowLine, "hay texto después del cierre de comillas.");
    } else cell += char;
  }
  if (quoted) csvError(rowLine, "hay un campo con comillas sin cerrar.");
  if (cell.length || cells.length || afterQuote) finish();
  return rows;
}

function numeric(value: string, field: string, line: number): number {
  const text = value.trim();
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
    !Number.isFinite(Number(text))
  )
    csvError(line, `${field} debe ser un número completo con punto decimal.`);
  return Number(text);
}

export function parseMeasurementCsv(
  text: string,
  plan: Plan,
  defaultApId: string,
  band: RFSettings["band"],
  source: string,
): RFMeasurement[] {
  if (
    typeof text !== "string" ||
    new TextEncoder().encode(text).byteLength > 20_000_000
  )
    csvError(1, "el archivo está vacío, no es texto o supera 20 MB.");
  if (typeof source !== "string" || source.length > 200)
    csvError(1, "la referencia de origen debe tener hasta 200 caracteres.");
  if (!["2.4", "5", "6"].includes(band))
    csvError(1, "la banda debe ser 2.4, 5 o 6 GHz.");
  const clean = text.replace(/^\uFEFF/, "");
  const rows = readCsv(clean, delimiterFor(clean));
  if (!rows.length) csvError(1, "falta la cabecera.");
  const header = rows[0].cells.map((cell) => cell.trim());
  const allowed = new Set([
    "x",
    "z",
    "floor",
    "rssi",
    "apId",
    "id",
    "band",
    "apX",
    "apZ",
    "apFloor",
    "source",
    "measuredAt",
  ]);
  if (
    new Set(header).size !== header.length ||
    header.some((column) => !allowed.has(column)) ||
    !["x", "z", "floor", "rssi"].every((column) => header.includes(column))
  )
    csvError(
      rows[0].line,
      "la cabecera debe contener x,z,floor,rssi y puede incluir los metadatos del CSV exportado, sin columnas repetidas o desconocidas.",
    );
  const hasSnapshot = ["apX", "apZ", "apFloor"].some((column) =>
    header.includes(column),
  );
  if (
    hasSnapshot &&
    !["apX", "apZ", "apFloor", "band", "apId"].every((column) =>
      header.includes(column),
    )
  )
    csvError(
      rows[0].line,
      "la posición histórica requiere apX, apZ, apFloor, band y apId juntos.",
    );
  if (rows.length === 1)
    csvError(rows[0].line, "el archivo no contiene mediciones.");
  const measurements: RFMeasurement[] = [],
    seen = new Map<string, number>();
  for (const row of rows.slice(1)) {
    if (row.cells.length !== header.length)
      csvError(row.line, "el número de campos no coincide con la cabecera.");
    const field = (name: string) =>
      row.cells[header.indexOf(name)]?.trim() ?? "";
    const x = numeric(field("x"), "x", row.line),
      z = numeric(field("z"), "z", row.line),
      displayedFloor = numeric(field("floor"), "floor", row.line),
      rssiDbm = numeric(field("rssi"), "rssi", row.line);
    if (
      !Number.isInteger(displayedFloor) ||
      displayedFloor < 1 ||
      displayedFloor > plan.brief.floors
    )
      csvError(
        row.line,
        `floor debe ser una planta entre 1 y ${plan.brief.floors}.`,
      );
    if (x < 0 || x > plan.brief.width || z < 0 || z > plan.brief.depth)
      csvError(row.line, "las coordenadas quedan fuera del edificio.");
    if (rssiDbm < -140 || rssiDbm > -10)
      csvError(row.line, "rssi debe estar entre -140 y -10 dBm.");
    const apId = field("apId") || defaultApId;
    const ap = plan.devices.find(
      (device) => device.id === apId && device.type === "ap",
    );
    if (!ap)
      csvError(row.line, `no existe el AP ${apId || "(sin seleccionar)"}.`);
    const floor = displayedFloor - 1;
    const rowBand = header.includes("band") ? field("band") : band;
    if (!["2.4", "5", "6"].includes(rowBand))
      csvError(row.line, "band debe ser 2.4, 5 o 6 GHz.");
    const apX = hasSnapshot ? numeric(field("apX"), "apX", row.line) : ap.x;
    const apZ = hasSnapshot ? numeric(field("apZ"), "apZ", row.line) : ap.z;
    const apFloor = hasSnapshot
      ? numeric(field("apFloor"), "apFloor", row.line) - 1
      : ap.floor;
    if (
      apX < 0 ||
      apX > plan.brief.width ||
      apZ < 0 ||
      apZ > plan.brief.depth ||
      !Number.isInteger(apFloor) ||
      apFloor < 0 ||
      apFloor >= plan.brief.floors
    )
      csvError(
        row.line,
        "la posición histórica del AP queda fuera del edificio.",
      );
    const fingerprint = JSON.stringify([
      x,
      z,
      floor,
      rssiDbm,
      apId,
      rowBand,
      apX,
      apZ,
      apFloor,
    ]);
    if (seen.has(fingerprint))
      csvError(
        row.line,
        `la medición duplica la línea ${seen.get(fingerprint)}.`,
      );
    seen.set(fingerprint, row.line);
    const imported = {
      id: header.includes("id") ? field("id") : crypto.randomUUID(),
      floor,
      x,
      z,
      rssiDbm,
      apId,
      band: rowBand as RFSettings["band"],
      apX,
      apZ,
      apFloor,
      source: header.includes("source")
        ? row.cells[header.indexOf("source")]
        : source,
      ...(field("measuredAt") ? { measuredAt: field("measuredAt") } : {}),
    };
    // Validate each extended row here so malformed metadata retains a CSV line number.
    try {
      validateRFMeasurements([imported], plan.brief, plan.devices);
    } catch (error) {
      csvError(
        row.line,
        error instanceof Error ? error.message : String(error),
      );
    }
    measurements.push(imported);
  }
  return validateRFMeasurements(measurements, plan.brief, plan.devices);
}

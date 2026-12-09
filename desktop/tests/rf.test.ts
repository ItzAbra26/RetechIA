import { describe, expect, it } from "vitest";
import { moveDevice } from "../src/domain/edits";
import { createLocalDesign, createPlan } from "../src/domain/planner";
import { DEFAULT_RF_SETTINGS } from "../src/domain/profiles";
import { calibrateRF, measurementComparison, measurementIsCurrent, parseMeasurementCsv, predictCoverage, predictSignal, rfSettingsFor } from "../src/domain/rf";
import { sampleBrief } from "../src/domain/sample";
import { validatePlan, validateRFMeasurements, validateRFSettings } from "../src/domain/schema";
import type { Plan, RFMeasurement, RFSettings, Room } from "../src/domain/types";

const fixture = (): Plan => { const brief = structuredClone(sampleBrief); return createPlan(brief, createLocalDesign(brief), "local"); };
const laboratory = (): Plan => {
  const plan = fixture(); const ap = plan.devices.find((device) => device.type === "ap")!;
  return { ...plan, design: { ...plan.design, rooms: [] }, devices: [{ ...ap, x: 2, z: 2, floor: 0 }], rf: { ...DEFAULT_RF_SETTINGS, pathLossExponent: 2, wallLossDb: 0, floorLossDb: 0, receiverHeight: 1.2, apHeight: 1.2 } };
};
const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const measurement = (plan: Plan, overrides: Partial<RFMeasurement> = {}): RFMeasurement => {
  const ap = plan.devices.find((device) => device.type === "ap")!;
  return { id: crypto.randomUUID(), floor: 0, x: 1, z: 1, rssiDbm: -65, apId: ap.id, band: "5", apX: ap.x, apZ: ap.z, apFloor: ap.floor, source: "Lecturas aportadas por el usuario", ...overrides };
};
const room = (id: string, x: number, z: number, width: number, depth: number): Room => ({ id, name: id, type: "meeting", floor: 0, x, z, width, depth });

describe("predictive RF model", () => {
  it("matches the 5 GHz 1 m free-space reference and declines with distance/frequency", () => {
    const plan = laboratory(); const ap = plan.devices[0];
    expect(predictSignal(plan, ap.id, { floor: 0, x: 3, z: 2 })).toBeCloseTo(-26.4294, 3);
    expect(predictSignal(plan, ap.id, { floor: 0, x: 8, z: 2 })).toBeLessThan(predictSignal(plan, ap.id, { floor: 0, x: 4, z: 2 }));
    expect(predictSignal(plan, ap.id, { floor: 0, x: 3, z: 2 }, { ...plan.rf!, band: "2.4" })).toBeGreaterThan(predictSignal(plan, ap.id, { floor: 0, x: 3, z: 2 }));
    expect(predictSignal(plan, ap.id, { floor: 0, x: ap.x, z: ap.z }, { ...plan.rf!, txPowerDbm: 40 })).toBe(-10);
    expect(() => predictSignal(plan, "missing", { floor: 0, x: 1, z: 1 })).toThrow(/AP/);
    expect(() => predictSignal(plan, ap.id, { floor: 0, x: NaN, z: 1 })).toThrow(/punto RF/);
  });

  it("deduplicates shared/partial walls and charges a corner once", () => {
    const empty = laboratory(); const ap = { ...empty.devices[0], x: 1, z: 2 }; const point = { floor: 0, x: 7, z: 2 };
    const plan = { ...empty, devices: [ap], design: { ...empty.design, rooms: [room("left", 0, 0, 4, 4), room("right-a", 4, 0, 4, 2), room("right-b", 4, 2, 4, 2)] } };
    const without = predictSignal(plan, ap.id, point);
    expect(predictSignal(plan, ap.id, point, { ...plan.rf!, wallLossDb: 6 })).toBeCloseTo(without - 6);
    expect(predictSignal(plan, ap.id, point, { ...plan.rf!, wallLossDb: 12 })).toBeCloseTo(without - 12);
    const corner = { ...plan, devices: [{ ...ap, z: 1 }], design: { ...plan.design, rooms: [room("lower", 0, 0, 4, 4), room("upper", 4, 4, 4, 4)] } };
    expect(predictSignal(corner, ap.id, { floor: 0, x: 7, z: 7 }, { ...corner.rf!, wallLossDb: 6 })).toBeCloseTo(predictSignal(corner, ap.id, { floor: 0, x: 7, z: 7 }) - 6);
  });

  it("uses AP/receiver height, floor attenuation and bounded RSSI", () => {
    const plan = laboratory(), id = plan.devices[0].id, point = { floor: 1, x: 2, z: 2 };
    const baseline = predictSignal(plan, id, point);
    expect(predictSignal(plan, id, point, { ...plan.rf!, floorLossDb: 18 })).toBeCloseTo(baseline - 18);
    expect(predictSignal(plan, id, { floor: 0, x: 2, z: 2 }, { ...plan.rf!, apHeight: 3.5 })).toBeLessThan(predictSignal(plan, id, { floor: 0, x: 2, z: 2 }));
    expect(predictSignal(plan, id, { floor: 1, x: 31, z: 21 }, { ...plan.rf!, txPowerDbm: -10, pathLossExponent: 6, floorLossDb: 60 })).toBe(-140);
  });

  it("limits the grid to 2500 cells, covers exact footprint area and never invents no-AP coverage", () => {
    const original = laboratory(); const plan = { ...original, brief: { ...original.brief, width: 80, depth: 79 }, rf: { ...original.rf!, gridStep: .5 } };
    const coverage = predictCoverage(plan, 0);
    expect(coverage.cells.length).toBeLessThanOrEqual(2500); expect(coverage.step).toBeGreaterThanOrEqual(1.6);
    expect(coverage.cells.reduce((sum, cell) => sum + cell.width * cell.depth, 0)).toBeCloseTo(80 * 79, 6);
    expect(coverage.apCount).toBe(1); expect(coverage.coveragePercent).toBeGreaterThanOrEqual(0); expect(coverage.coveragePercent).toBeLessThanOrEqual(100);
    const absent = predictCoverage({ ...plan, devices: [] }, 0);
    expect(absent.coveragePercent).toBeNull(); expect(absent.apCount).toBe(0); expect(absent.cells.every((cell) => cell.apId === null && cell.rssiDbm === -140)).toBe(true);
    expect(() => predictCoverage(plan, 2)).toThrow(/planta/);
  });
});

describe("actual measurement CSV", () => {
  it("imports BOM, quoted semicolon fields and explicit/default AP references without fabricating timestamps", () => {
    const plan = fixture(), ap = plan.devices.find((device) => device.type === "ap")!;
    const rows = parseMeasurementCsv(`\uFEFF"x";"z";"floor";"rssi";"apId"\r\n"1.5";"2.25";"1";"-64.5";"${ap.id}"\r\n2;3;2;-70;\r\n`, plan, ap.id, "5", "mediciones.csv");
    expect(rows).toHaveLength(2); expect(rows[0]).toMatchObject({ floor: 0, x: 1.5, z: 2.25, rssiDbm: -64.5, apId: ap.id, apX: ap.x, apZ: ap.z, apFloor: ap.floor, source: "mediciones.csv" });
    expect(rows[1].floor).toBe(1); expect(rows[0].id).not.toBe(rows[1].id); expect(rows[0].measuredAt).toBeUndefined();
    expect(validateRFMeasurements(rows, plan.brief, plan.devices)).toEqual(rows);
  });

  it("reports exact bad row numbers and rejects partial numbers, formulas, wrong floors/APs, duplicates and malformed quoting", () => {
    const plan = fixture(), ap = plan.devices.find((device) => device.type === "ap")!;
    const parse = (text: string) => parseMeasurementCsv(text, plan, ap.id, "5", "survey.csv");
    for (const value of ["-65dBm", "NaN", "Infinity", "=1+1", "0x10"]) expect(() => parse(`x,z,floor,rssi\n1,2,1,${value}`)).toThrow(/CSV línea 2/);
    expect(() => parse("x,z,floor,rssi\n1,2,1,-65\n40,2,1,-65")).toThrow(/CSV línea 3.*fuera/);
    expect(() => parse("x,z,floor,rssi\n1,2,0,-65")).toThrow(/CSV línea 2.*floor/);
    expect(() => parse("x,z,floor,rssi,apId\n1,2,1,-65,missing")).toThrow(/CSV línea 2.*AP/);
    expect(() => parse("x,z,floor,rssi\n1,2,1,-65\n1,2,1,-65")).toThrow(/CSV línea 3.*duplica la línea 2/);
    expect(() => parse('x,z,floor,rssi\n"1,2,1,-65')).toThrow(/CSV línea 2.*comillas/);
    expect(() => parse("x,z,floor,rssi,channel\n1,2,1,-65,36")).toThrow(/CSV línea 1.*cabecera/);
    expect(() => parse("x;z;floor;rssi\n1,5;2;1;-65")).toThrow(/CSV línea 2.*punto decimal/);
    expect(() => parseMeasurementCsv("x,z,floor,rssi\n1,2,1,-65", plan, ap.id, "5", "a".repeat(201))).toThrow(/CSV línea 1/);
  });
});

describe("measurement provenance and calibration", () => {
  it("keeps survey records but excludes moved APs and other bands from metrics", () => {
    const plan = fixture(); const ap = plan.devices.find((device) => device.type === "ap" && device.floor === 0)!;
    plan.measurements = [measurement(plan), measurement(plan, { band: "2.4" })];
    expect(measurementComparison(plan)).toMatchObject({ validCount: 1, staleCount: 1 });
    expect(measurementIsCurrent(plan.measurements[0], plan)).toBe(true);
    const room = plan.design.rooms.find((item) => item.type === "reception" && item.floor === 0)!;
    const moved = moveDevice(plan, ap.id, room.x + .6, room.z + .6, room.id);
    expect(moved.measurements).toEqual(plan.measurements); expect(measurementIsCurrent(plan.measurements[0], moved)).toBe(false);
    expect(measurementComparison(moved)).toEqual({ validCount: 0, staleCount: 2, mae: null, rmse: null });
    expect(measurementComparison({ ...plan, measurements: [] })).toEqual({ validCount: 0, staleCount: 0, mae: null, rmse: null });
  });

  it("fits a robust offset on training only and reports improvement on held-out synthetic observations", () => {
    const plan = laboratory(); const ap = plan.devices[0];
    plan.measurements = Array.from({ length: 10 }, (_, index) => {
      const point = { floor: 0, x: 4 + index, z: 3 };
      return measurement(plan, { ...point, id: uuid(index), rssiDbm: predictSignal(plan, ap.id, point) + (index === 0 ? 28 : 8) });
    });
    const result = calibrateRF(plan);
    expect(result.trainingCount).toBe(8); expect(result.validationCount).toBe(2); expect(result.offsetDb).toBeCloseTo(8); expect(result.maeBefore).toBeCloseTo(8); expect(result.maeAfter).toBeCloseTo(0);
    expect(plan.rf!.calibrationOffsetDb).toBe(0); expect(result.settings.calibrationOffsetDb).toBeCloseTo(8);
    expect(() => calibrateRF({ ...plan, measurements: plan.measurements!.slice(0, 4) })).toThrow(/cinco/);
  });

  it("reports exact error metrics and bounds fitted correction without using held-out values for training", () => {
    const plan = laboratory(); const ap = plan.devices[0];
    plan.measurements = [3, 4].map((error, index) => { const point = { floor: 0, x: 5 + index, z: 4 }; return measurement(plan, { ...point, rssiDbm: predictSignal(plan, ap.id, point) + error }); });
    const metrics = measurementComparison(plan); expect(metrics.mae).toBeCloseTo(3.5); expect(metrics.rmse).toBeCloseTo(Math.sqrt(12.5));
    plan.rf = { ...plan.rf!, pathLossExponent: 6 };
    plan.measurements = Array.from({ length: 10 }, (_, index) => { const point = { floor: 0, x: 20 + index, z: 3 }; return measurement(plan, { ...point, id: uuid(index), rssiDbm: predictSignal(plan, ap.id, point) + (index % 5 === 4 ? 40 : 50) }); });
    const result = calibrateRF(plan); expect(result.offsetDb).toBe(30); expect(result.maeBefore).toBeCloseTo(40); expect(result.maeAfter).toBeCloseTo(10);
  });

  it("persists only bounded RF settings and survey records including the original AP snapshot", () => {
    const plan = fixture(); plan.rf = { ...DEFAULT_RF_SETTINGS, calibrationOffsetDb: 3.5 }; plan.measurements = [measurement(plan, { measuredAt: "2026-11-26T10:30:00+01:00" })];
    const imported = validatePlan({ ...plan, rf: { ...plan.rf, apiKey: "SECRET" }, measurements: [{ ...plan.measurements![0], raster: "SECRET" }] });
    expect(imported.rf).toEqual(plan.rf); expect(imported.measurements).toEqual(plan.measurements); expect(JSON.stringify(imported)).not.toContain("SECRET");
    expect(rfSettingsFor(fixture())).toEqual(DEFAULT_RF_SETTINGS);
    expect(() => validateRFSettings({ ...DEFAULT_RF_SETTINGS, wallLossDb: Infinity })).toThrow(/RF/);
    expect(() => validateRFSettings({ ...DEFAULT_RF_SETTINGS, calibrationOffsetDb: 31 })).toThrow(/RF/);
    expect(() => validateRFMeasurements([{ ...plan.measurements![0], x: NaN }], plan.brief, plan.devices)).toThrow(/mediciones RF/);
    expect(() => validateRFMeasurements([{ ...plan.measurements![0], rssiDbm: -150 }], plan.brief, plan.devices)).toThrow(/mediciones RF/);
    expect(() => validateRFMeasurements([{ ...plan.measurements![0], apId: "router-01" }], plan.brief, plan.devices)).toThrow(/AP inexistente/);
    expect(() => validateRFMeasurements([plan.measurements![0], plan.measurements![0]], plan.brief, plan.devices)).toThrow(/únicos/);
    expect(() => validateRFMeasurements([{ ...plan.measurements![0], source: "x".repeat(201) }], plan.brief, plan.devices)).toThrow();
    expect(() => validateRFMeasurements(Array.from({ length: 10001 }, (_, index) => ({ ...plan.measurements![0], id: uuid(index) })), plan.brief, plan.devices)).toThrow(/mediciones RF/);
  });
});

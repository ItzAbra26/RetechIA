import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { createLocalDesign, createPlan } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";
import { buildExportFiles } from "../src/domain/export";
import { buildReportHtml, coverageSvg } from "../src/domain/report";
import { measurementComparison, parseMeasurementCsv } from "../src/domain/rf";
const { validateBundle, prepareReportHTML } = createRequire(import.meta.url)("../electron/files.cjs");

it("exports a six-floor survey with 10000 long-source observations within native limits", () => {
  const brief = { ...sampleBrief, floors: 6, width: 80, depth: 80,
    baseNetwork: "10.0.0.0/8", accessPointsPerFloor: 4,
    departments: Array.from({length: 6}, (_, floor) => ({name: `Equipo ${floor + 1}`, hosts: 12, floor})) };
  const plan = createPlan(brief, createLocalDesign(brief), "local");
  const ap = plan.devices.find(device => device.type === "ap")!;
  plan.measurements = Array.from({length: 10000}, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, floor: index % 6, x: (index % 800) / 10, z: Math.floor(index / 800),
    rssiDbm: -60, apId: ap.id, band: "5" as const,
    apX: ap.x, apZ: ap.z, apFloor: ap.floor, source: "測".repeat(200),
  }));
  const files = buildExportFiles(plan);
  const html = files.find(file => file.path === "informe-cliente.html")!.content;
  expect(() => prepareReportHTML(html)).not.toThrow();
  expect(() => validateBundle(files)).not.toThrow();
  expect(html).toContain("10000 / 0");
  expect(html).toContain("Anexo · Cobertura Wi-Fi");
  const json = JSON.parse(files.find(file => file.path === "analisis-wifi.json")!.content);
  expect(json.floors).toHaveLength(6);
  expect(json.floors.every((floor: { cells: unknown[] }) => floor.cells.length <= 2500)).toBe(true);
  const readings = parseMeasurementCsv(files.find(file => file.path === "mediciones-wifi.csv")!.content,
    plan, ap.id, "2.4", "archivo-importado.csv");
  expect(readings).toEqual(plan.measurements);
}, 30000);

it("prints no fake RSSI when a project has no AP", () => {
  const brief = { ...sampleBrief, wifi: false };
  const plan = createPlan(brief, createLocalDesign(brief), "local");
  expect(coverageSvg(plan, 0)).not.toContain("-140");
  expect(buildReportHtml(plan)).not.toContain("Anexo · Cobertura Wi-Fi");
});

it("preserves historical AP positions and bands when reimporting the survey archive", () => {
  const plan = createPlan(sampleBrief, createLocalDesign(sampleBrief), "local");
  const ap = plan.devices.find(device => device.type === "ap")!;
  plan.measurements = [{id:crypto.randomUUID(),floor:0,x:3,z:4,rssiDbm:-60,
    apId:ap.id,band:"2.4",apX:ap.x + .25,apZ:ap.z,apFloor:ap.floor,
    source:'Registro, "origen"\nsegunda línea',measuredAt:"2026-11-26T10:30:00+01:00"}];
  const file = buildExportFiles(plan).find(file => file.path === "mediciones-wifi.csv")!;
  expect(file.content).not.toContain("'-60");
  const readings = parseMeasurementCsv(file.content,plan,ap.id,"5","otro.csv");
  expect(readings).toEqual(plan.measurements);
  expect(measurementComparison({...plan,measurements:readings})).toMatchObject({validCount:0,staleCount:1});
  expect(() => parseMeasurementCsv("x,z,floor,rssi,apX\n1,2,1,-60,3",plan,ap.id,"5","survey.csv")).toThrow(/histórica/);
  expect(() => parseMeasurementCsv("x,z,floor,rssi,band\n1,2,1,-60,7",plan,ap.id,"5","survey.csv")).toThrow(/CSV línea 2.*band/);
});

it("keeps a bounded export and escapes untrusted measurement provenance in SVG titles", () => {
  expect(() => validateBundle([{path:"large.csv",content:"a".repeat(64_000_001)}])).toThrow("64 MB");
  const plan = createPlan(sampleBrief, createLocalDesign(sampleBrief), "local");
  const ap = plan.devices.find(device => device.type === "ap")!;
  plan.measurements = [{id:crypto.randomUUID(),floor:0,x:3,z:4,rssiDbm:-60,
    apId:ap.id,band:"5",apX:ap.x,apZ:ap.z,apFloor:ap.floor,
    source:'</title><script>alert("x")</script>'}];
  const svg = coverageSvg(plan, 0);
  expect(svg).not.toContain("<script>");
  expect(svg).toContain("&lt;script&gt;");
});

import { describe, it, expect } from "vitest";
import { createPlan, createLocalDesign } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";
import {
  auditPlan,
  materialList,
  estimateCost,
} from "../src/domain/engineering";
import {
  DEFAULT_BUDGET_SETTINGS,
  DEFAULT_ENGINEERING_PROFILE,
} from "../src/domain/profiles";
import { updateCableRoute } from "../src/domain/edits";
import { buildReportHtml } from "../src/domain/report";
import { buildExportFiles } from "../src/domain/export";
const sample = () =>
  createPlan(sampleBrief, createLocalDesign(sampleBrief), "local");
describe("materiales y costes trazables", () => {
  it("cuenta equipos reales, paneles por planta con crecimiento y extremos ópticos", () => {
    const p = sample(),
      rows = materialList(p);
    expect(rows.find((r) => r.id === "workstation")!.quantity).toBe(58);
    expect(rows.find((r) => r.id === "patch-panel")!.quantity).toBe(4);
    expect(rows.find((r) => r.id === "sfp")!.quantity).toBe(
      p.links.filter((l) => l.medium === "fiber").length * 2,
    );
    expect(rows.find((r) => r.id === "cat6")!.quantity).toBe(
      Math.ceil(
        p.links
          .filter((l) => l.medium === "cat6")
          .reduce((n, l) => n + l.length, 0),
      ),
    );
  });
  it("distingue precios desconocidos de ceros introducidos", () => {
    const p = sample();
    expect(estimateCost(p).complete).toBe(false);
    p.budget = {
      ...DEFAULT_BUDGET_SETTINGS,
      unitPrices: Object.fromEntries(materialList(p).map((r) => [r.id, 0])),
    };
    expect(estimateCost(p).complete).toBe(true);
    expect(estimateCost(p).total).toBe(0);
  });
  it("calcula mano de obra, contingencia e impuestos con céntimos coherentes", () => {
    const p = sample();
    p.budget = {
      ...DEFAULT_BUDGET_SETTINGS,
      unitPrices: { gateway: 100 },
      laborHours: 1.5,
      laborRate: 40,
      taxPercent: 21,
      contingencyPercent: 10,
    };
    const q = estimateCost(p);
    expect(q.materials).toBe(100);
    expect(q.labor).toBe(60);
    expect(q.contingency).toBe(16);
    expect(q.tax).toBe(36.96);
    expect(q.total).toBe(212.96);
    expect(q.missingPrices).toBe(materialList(p).length - 1);
  });
});
describe("comprobaciones técnicas", () => {
  it("detecta presupuesto PoE, puertos de cobre/ópticos y rack insuficientes", () => {
    const p = sample();
    p.engineering = {
      ...DEFAULT_ENGINEERING_PROFILE,
      accessCopperPorts: 1,
      coreFiberPorts: 0,
      accessPoeBudgetWatts: 0,
      rackUnits: 1,
    };
    const f = auditPlan(p);
    expect(
      f.some((x) => x.id.startsWith("poe-") && x.severity === "error"),
    ).toBe(true);
    expect(
      f.some((x) => x.id.startsWith("ports-") && x.severity === "error"),
    ).toBe(true);
    expect(f.some((x) => x.id.startsWith("fiber-"))).toBe(true);
    expect(f.some((x) => x.id.startsWith("rack-"))).toBe(true);
  });
  it("detecta IP duplicadas y equipos sin camino al gateway", () => {
    const p = sample(),
      pcs = p.devices.filter((d) => d.type === "computer");
    pcs[1].ip = pcs[0].ip;
    p.links = p.links.filter((l) => l.to !== pcs[0].id && l.from !== pcs[0].id);
    const f = auditPlan(p);
    expect(f.some((x) => x.id === `ip-${pcs[1].id}`)).toBe(true);
    expect(f.some((x) => x.id === `isolated-${pcs[0].id}`)).toBe(true);
  });
  it("evalúa la ruta manual real y actualiza el material", () => {
    const b = {
      ...sampleBrief,
      floors: 1,
      width: 80,
      depth: 60,
      serverCount: 0,
      wifi: false,
      departments: [{ name: "Equipo", hosts: 4, floor: 0 }],
    };
    const p = createPlan(b, createLocalDesign(b), "local"),
      pc = p.devices.find((d) => d.type === "computer")!,
      link = p.links.find((l) => l.to === pc.id)!,
      sw = p.devices.find((d) => d.id === link.from)!;
    const edited = updateCableRoute(p, link.id, [
      [sw.x, 1.65, sw.z],
      [79, 1.65, sw.z],
      [79, 1.65, 59],
      [pc.x, 1.65, 59],
      [pc.x, 1.65, pc.z],
    ]);
    expect(
      auditPlan(edited).some(
        (f) => f.id === `copper-${link.id}` && f.severity === "error",
      ),
    ).toBe(true);
    expect(
      materialList(edited).find((r) => r.id === "cat6")!.quantity,
    ).toBeGreaterThan(materialList(p).find((r) => r.id === "cat6")!.quantity);
  });
});
describe("informe coherente y contenido no ejecutable", () => {
  it("escapa texto y entrega todas las plantas, avisos y partidas sin inventar precios", () => {
    const p = sample();
    p.brief.name = '<script>alert("x")</script>';
    const html = buildReportHtml(p);
    expect(html).not.toContain("<script>alert(");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Planta 1");
    expect(html).toContain("Planta 2");
    expect(html).toContain("Sin cotizar");
    expect(html).toContain("Presupuesto parcial");
    expect(html).toContain("script-src");
  });
  it("exporta informe HTML, auditoría y presupuesto junto a la instalación", () => {
    const files = buildExportFiles(sample());
    expect(
      files.find((f) => f.path === "informe-cliente.html")!.content,
    ).toContain("Dossier de red");
    expect(
      JSON.parse(files.find((f) => f.path === "presupuesto.json")!.content)
        .missingPrices,
    ).toBeGreaterThan(0);
    expect(
      files.find((f) => f.path === "materiales-presupuesto.csv")!.content,
    ).toContain("SIN COTIZAR");
    expect(
      JSON.parse(
        files.find((f) => f.path === "revision-tecnica.json")!.content,
      ).some((x: { id: string }) => x.id === "rf-pending"),
    ).toBe(true);
  });
});

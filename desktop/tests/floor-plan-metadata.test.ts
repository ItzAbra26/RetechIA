import { describe, expect, it } from "vitest";
import { buildExportFiles } from "../src/domain/export";
import { createLocalDesign, createPlan } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";
import { validateFloorPlanReferences, validatePlan } from "../src/domain/schema";

const brief = () => structuredClone(sampleBrief);
const reference = (floor = 0) => ({
  id: `drawing-${floor}`,
  name: "Edificio Norte.pdf",
  floor,
  width: 1600,
  height: 1200,
  page: floor + 1,
  reference: "Plano aportado por el cliente; confirmar escala en obra.",
});
const plan = () => { const b = brief(); return createPlan(b, createLocalDesign(b), "ai"); };

describe("floor plan reference metadata", () => {
  it("keeps only metadata when validating image attachments", () => {
    const attachment = { ...reference(), mimeType: "image/png", data: "SECRET_RASTER_BASE64", apiKey: "SECRET_API_KEY", images: ["OTHER_RASTER"] };
    expect(validateFloorPlanReferences([attachment], brief())).toEqual([reference()]);
  });

  it("roundtrips plan references while preserving the 3D design and rebuilt network", () => {
    const original = plan();
    const restored = validatePlan(JSON.parse(JSON.stringify({ ...original, floorPlanReferences: [reference(), reference(1)] })));
    expect(restored.floorPlanReferences).toEqual([reference(), reference(1)]);
    expect(restored.design).toEqual(original.design);
    expect(restored.devices).toEqual(original.devices);
    expect(restored.links).toEqual(original.links);
    expect(restored.id).toBe(original.id);
  });

  it("exports references separately and explains that original plans must be attached again", () => {
    const files = buildExportFiles({ ...plan(), floorPlanReferences: [reference()] });
    expect(JSON.parse(files.find((file) => file.path === "planos-referencia.json")!.content)).toEqual([reference()]);
    expect(JSON.parse(files.find((file) => file.path === "proyecto.retech.json")!.content).floorPlanReferences).toEqual([reference()]);
    const guide = files.find((file) => file.path === "INSTALACION.md")!.content;
    expect(guide).toContain("Diseño guiado por planos");
    expect(guide).toContain("archivos originales y las imágenes rasterizadas no están incluidos");
    expect(guide).toContain("volver a adjuntar los originales");
    expect(guide).toContain("no un modelo CAD");
    expect(guide).toContain("Confirmar escala, dimensiones y muros in situ");
  });

  it("drops raw raster bytes and unrelated secrets from all serialized exports", () => {
    const input = { ...plan(), floorPlanReferences: [{ ...reference(), data: "SECRET_RASTER_BASE64", mimeType: "image/png", images: ["SECRET_IMAGE"], secret: "SECRET_TOKEN" }], images: ["SECRET_PROJECT_IMAGE"], apiKey: "SECRET_API_KEY" };
    const restored = validatePlan(input);
    expect(restored.floorPlanReferences).toEqual([reference()]);
    const serialized = JSON.stringify(restored) + buildExportFiles(input).map((file) => file.content).join("\n");
    expect(serialized).not.toContain("SECRET_");
    expect(serialized).not.toContain('"mimeType"');
    expect(serialized).not.toContain('"data"');
  });

  it("continues importing projects without references and omits the optional export", () => {
    const restored = validatePlan(plan());
    expect(restored.floorPlanReferences).toBeUndefined();
    expect(validateFloorPlanReferences(undefined, brief())).toEqual([]);
    expect(validateFloorPlanReferences([], brief())).toEqual([]);
    expect(buildExportFiles(restored).some((file) => file.path === "planos-referencia.json")).toBe(false);
  });

  it("accepts six distinct floors but rejects duplicates and nonexistent floors", () => {
    const b = { ...brief(), floors: 6 };
    const refs = Array.from({ length: 6 }, (_, floor) => reference(floor));
    expect(validateFloorPlanReferences(refs, b)).toHaveLength(6);
    expect(() => validateFloorPlanReferences([...refs, reference(0)], b)).toThrow();
    expect(() => validateFloorPlanReferences([reference(), { ...reference(1), floor: 0 }], brief())).toThrow(/por planta/);
    expect(() => validateFloorPlanReferences([reference(), { ...reference(1), id: reference().id }], brief())).toThrow(/únicos/);
    expect(() => validateFloorPlanReferences([reference(2)], brief())).toThrow(/inexistente/);
  });

  it("enforces integer pixel dimensions and the four million pixel ceiling", () => {
    const ref = reference();
    expect(validateFloorPlanReferences([{ ...ref, width: 2000, height: 2000 }], brief())).toHaveLength(1);
    expect(validateFloorPlanReferences([{ ...ref, width: 64, height: 64 }], brief())).toHaveLength(1);
    for (const changed of [{ width: 63 }, { width: 2401 }, { height: 63 }, { height: 2401 }, { width: 1200.5 }, { width: 2400, height: 1667 }, { width: NaN }]) expect(() => validateFloorPlanReferences([{ ...ref, ...changed }], brief())).toThrow();
  });

  it("rejects unsafe names, identifiers, excess text and out of range PDF pages", () => {
    const ref = reference();
    for (const name of ["floor.SVG", "floor.svgz", "../floor.png", "C:\\floor.png", "floor\u0000.png", "a".repeat(201)]) expect(() => validateFloorPlanReferences([{ ...ref, name }], brief())).toThrow();
    for (const changed of [{ id: "bad/id" }, { id: "" }, { reference: "a".repeat(501) }, { page: 0 }, { page: 1001 }, { page: 1.5 }, { floor: -1 }]) expect(() => validateFloorPlanReferences([{ ...ref, ...changed }], brief())).toThrow();
    expect(validateFloorPlanReferences([{ ...ref, page: 1000 }], brief())[0].page).toBe(1000);
    expect(validateFloorPlanReferences([{ ...ref, page: undefined, name: "foto-planta.JPG" }], brief())).toHaveLength(1);
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  mkdir,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { buildingFloorPng } from "./fixtures/floor-plans";
const require = createRequire(import.meta.url);
const {
  Workspace,
  projectKey,
  MAX_PROJECT_BYTES,
  atomicWriteFile,
} = require("../electron/workspace.cjs");
const {
  validateProjectShape,
  prepareReportHTML,
} = require("../electron/files.cjs");

let profile: string;
let clock: number;
let store: any;
const plan = (id = "Sede Málaga / edificio α", name = "Sede Málaga") => ({
  version: 1,
  id,
  createdAt: "2026-11-26T00:00:00.000Z",
  source: "local",
  brief: { name, floors: 2 },
  design: { rooms: [], summary: "Test", assumptions: [] },
  devices: [{ id: "pc-1" }],
  links: [],
  subnets: [],
  warnings: [],
  edits: {
    devicePlacements: [{ deviceId: "pc-1", roomId: "r1", x: 2, z: 3 }],
    cableRoutes: [],
  },
  budget: {
    currency: "EUR",
    unitPrices: { computer: 450 },
    laborRate: 35,
    notes: "Conservar presupuesto",
  },
});
beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), "retech-workspace-unit-"));
  clock = 1795641600000;
  store = new Workspace(profile, { now: () => clock });
});
afterEach(async () => {
  if (path.basename(profile).startsWith("retech-workspace-unit-"))
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    });
});

describe("Project library on real local files", () => {
  it("hashes Unicode project IDs, preserves budgets/edits and lists projects by update time", async () => {
    const first = plan();
    await store.autosaveProject(first);
    clock += 1000;
    const second = plan("otra-sede", "Centro nuevo");
    await store.autosaveProject(second);
    expect(await store.loadWorkspaceProject(first.id)).toEqual(first);
    const summaries = await store.listProjects();
    expect(summaries.map((item: any) => item.name)).toEqual([
      "Centro nuevo",
      "Sede Málaga",
    ]);
    expect(summaries[0]).toMatchObject({
      id: second.id,
      floors: 2,
      devices: 1,
      source: "local",
    });
    const directories = await readdir(
      path.join(profile, "workspace", "projects"),
    );
    expect(directories).toContain(
      createHash("sha256").update(first.id).digest("hex"),
    );
    expect(directories.every((name) => /^[a-f0-9]{64}$/.test(name))).toBe(true);
  });
  it("does not archive unchanged content or every rapid autosave; a restore makes a fresh revision", async () => {
    const original = plan();
    await store.autosaveProject(original);
    expect(await store.listRevisions(original.id)).toHaveLength(1);
    clock += 1000;
    await store.autosaveProject({
      ...original,
      brief: { ...original.brief, name: "Nombre editado" },
    });
    expect(await store.listRevisions(original.id)).toHaveLength(1);
    clock += 15000;
    const edited = {
      ...original,
      brief: { ...original.brief, name: "Revisión estable" },
    };
    await store.autosaveProject(edited);
    const entries = await store.listRevisions(original.id);
    expect(entries).toHaveLength(2);
    clock += 1000;
    await store.autosaveProject(
      Object.fromEntries(Object.entries(edited).reverse()),
    );
    expect(await store.listRevisions(original.id)).toHaveLength(2);
    const restored = await store.restoreRevision(original.id, entries[1].id);
    expect(restored).toEqual(original);
    expect(await store.loadWorkspaceProject(original.id)).toEqual(original);
    expect(await store.listRevisions(original.id)).toHaveLength(3);
  });
  it("keeps at most 30 revisions while retaining the current project", async () => {
    const original = plan();
    for (let index = 0; index < 36; index++) {
      clock += 16000;
      await store.autosaveProject({
        ...original,
        brief: { ...original.brief, name: `Versión ${index}` },
      });
    }
    expect(await store.listRevisions(original.id)).toHaveLength(30);
    expect((await store.loadWorkspaceProject(original.id)).brief.name).toBe(
      "Versión 35",
    );
    const files = await readdir(
      path.join(
        profile,
        "workspace",
        "projects",
        projectKey(original.id),
        "revisions",
      ),
    );
    expect(files.filter((name) => name.endsWith(".json"))).toHaveLength(30);
  });
  it("recovers a valid backup after a corrupt current file and rejects two damaged copies", async () => {
    const original = plan();
    await store.autosaveProject(original);
    clock += 16000;
    await store.autosaveProject({
      ...original,
      brief: { ...original.brief, name: "Cambio" },
    });
    const directory = path.join(
      profile,
      "workspace",
      "projects",
      projectKey(original.id),
    );
    await writeFile(path.join(directory, "current.json"), "{truncated");
    expect(await store.loadWorkspaceProject(original.id)).toEqual(original);
    expect(
      JSON.parse(await readFile(path.join(directory, "current.json"), "utf8"))
        .plan,
    ).toEqual(original);
    await writeFile(path.join(directory, "current.json"), "{bad");
    await writeFile(path.join(directory, "current.backup.json"), "{bad");
    await expect(store.loadWorkspaceProject(original.id)).rejects.toThrow(
      "recuperar",
    );
  });
  it("serializes concurrent writes and rejects oversized/corrupt project files", async () => {
    const original = plan();
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        store.autosaveProject({
          ...original,
          brief: { ...original.brief, name: `Concurrente ${index}` },
        }),
      ),
    );
    expect((await store.loadWorkspaceProject(original.id)).brief.name).toBe(
      "Concurrente 7",
    );
    const directory = path.join(
      profile,
      "workspace",
      "projects",
      projectKey(original.id),
    );
    expect(
      (await readdir(directory)).some((name) => name.includes(".tmp-")),
    ).toBe(false);
    await expect(
      store.autosaveProject({
        ...original,
        padding: "x".repeat(MAX_PROJECT_BYTES),
      }),
    ).rejects.toThrow("20 MB");
    expect(() =>
      validateProjectShape({ ...original, padding: "€".repeat(7_000_000) }),
    ).toThrow("20 MB");
    await expect(store.loadWorkspaceProject("unknown")).rejects.toThrow(
      "disponible",
    );
    await expect(
      store.restoreRevision(original.id, "../../secret"),
    ).rejects.toThrow("revisión");
    for (const id of ["", "x".repeat(101), "bad\u0000id"])
      expect(() => projectKey(id)).toThrow();
  });
  it("does not follow redirected workspace folders or project snapshots outside the workspace", async () => {
    const outside = path.join(profile, "outside");
    await mkdir(outside);
    const assets = path.join(profile, "workspace", "assets");
    await mkdir(path.dirname(assets), { recursive: true });
    await symlink(outside, assets, "junction");
    await expect(store.loadFloorPlanAsset("a".repeat(64))).rejects.toThrow(
      "enlaces",
    );
    expect(await readdir(outside)).toEqual([]);
  });
  it("replaces a selected file atomically without leaving temporary copies", async () => {
    const target = path.join(profile, "atomic.json");
    await atomicWriteFile(target, "first");
    await atomicWriteFile(target, "second");
    expect(await readFile(target, "utf8")).toBe("second");
    expect(
      (await readdir(profile)).some((name) => name.includes(".tmp-")),
    ).toBe(false);
  });
});

describe("Content-addressed local floor plan assets", () => {
  it("persists validated rasters once per hash and returns references without embedded bytes", async () => {
    const bytes = buildingFloorPng();
    const data = bytes.toString("base64");
    const image = {
      id: "floor-one",
      name: "edificio.pdf",
      floor: 0,
      width: 320,
      height: 240,
      page: 1,
      reference: "32 m",
      mimeType: "image/png",
      data,
    };
    const references = await store.storeFloorPlans([
      image,
      { ...image, id: "floor-two", floor: 1, page: 2 },
    ]);
    const expected = createHash("sha256").update(bytes).digest("hex");
    expect(references[0].assetId).toBe(expected);
    expect(references[1].assetId).toBe(expected);
    expect(references[0]).not.toHaveProperty("data");
    expect(references[0]).not.toHaveProperty("mimeType");
    expect(await store.loadFloorPlanAsset(expected)).toEqual({
      data,
      mimeType: "image/png",
    });
    expect(await readdir(path.join(profile, "workspace", "assets"))).toEqual([
      `${expected}.json`,
    ]);
    expect(await store.loadFloorPlanAsset("b".repeat(64))).toBeNull();
    await expect(store.loadFloorPlanAsset("../outside")).rejects.toThrow(
      "referencia",
    );
    await writeFile(
      path.join(profile, "workspace", "assets", `${expected}.json`),
      "{corrupt",
    );
    expect(await store.loadFloorPlanAsset(expected)).toBeNull();
  });
  it("rejects unsafe raster metadata before writing files", async () => {
    await expect(
      store.storeFloorPlans([
        {
          id: "bad",
          name: "image.svg",
          floor: 0,
          width: 320,
          height: 240,
          reference: "",
          mimeType: "image/png",
          data: buildingFloorPng().toString("base64"),
        },
      ]),
    ).rejects.toThrow();
    expect(await readdir(profile)).toEqual([]);
  });
});

describe("Report boundary", () => {
  it("adds an immutable restrictive CSP before supplied HTML and enforces a 5 MB limit", () => {
    const document = prepareReportHTML(
      '<html><head><style>body{color:blue}</style></head><body><script>fetch("https://invalid.test")</script><h1>Informe</h1></body></html>',
    );
    expect(document.indexOf("script-src 'none'")).toBeLessThan(
      document.indexOf("<script>"),
    );
    expect(document).toContain("connect-src 'none'");
    expect(document).toContain("img-src data:");
    expect(() => prepareReportHTML("x".repeat(5_000_001))).toThrow("5 MB");
    expect(() => prepareReportHTML(42)).toThrow("informe");
  });
});

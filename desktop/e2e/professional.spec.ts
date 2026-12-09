import { test, expect, _electron as electron } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { mkdtemp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildingFloorPng } from "../tests/fixtures/floor-plans";
import { buildReportHtml } from "../src/domain/report";
import { createPlan, createLocalDesign } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";
let app: ElectronApplication, page: Page, profile: string, errors: string[];
async function launch() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.RETECH_DEV_URL;
  env.RETECH_USER_DATA = profile;
  env.RETECH_HEADLESS = "1";
  app = await electron.launch({
    args: [".", "--enable-unsafe-swiftshader"],
    cwd: process.cwd(),
    env,
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(
    page.getByRole("dialog", { name: "Tu IA. Tu espacio de trabajo." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
}
test.beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), "retech-professional-"));
  errors = [];
  await launch();
});
test.afterEach(async () => {
  await app?.close();
  if (path.basename(profile).startsWith("retech-professional-"))
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 250,
    });
});

test("recupera un proyecto con 10000 observaciones cuando supera la caché del navegador", async () => {
  test.setTimeout(120000);
  const project = createPlan({...sampleBrief,name:"Encuesta grande"},createLocalDesign(sampleBrief),"local");
  const ap = project.devices.find(device => device.type === "ap")!;
  project.measurements = Array.from({length:10000},(_,index)=>({id:`00000000-0000-4000-8000-${String(index).padStart(12,"0")}`,
    floor:0,x:1 + index / 1000,z:2,rssiDbm:-60,apId:ap.id,band:"5" as const,
    apX:ap.x,apZ:ap.z,apFloor:ap.floor,source:"測".repeat(200)}));
  const file=path.join(profile,"large.retech.json");
  await writeFile(file,JSON.stringify(project),"utf8");
  // Simulate Chromium quota exhaustion deterministically; native writes stay real.
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==="retech-project" && value.length>1_000_000) throw new DOMException("Quota exceeded","QuotaExceededError");
      return original.call(this,key,value);
    };
  });
  await app.evaluate(({dialog},target)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[target]});},file);
  await page.getByRole("button",{name:"Abrir proyecto",exact:true}).click();
  await expect(page.getByRole("heading",{level:1})).toHaveText("Encuesta grande");
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem("retech-project-recovery"))).toBe(project.id);
  await expect(page.locator(".autosave")).toContainText("Guardado en biblioteca");
  await app.close();
  await launch();
  await expect(page.getByRole("heading",{level:1})).toHaveText("Encuesta grande");
  const saved=await page.evaluate(id=>window.retech!.loadWorkspaceProject(id),project.id);
  expect(saved.measurements).toHaveLength(10000);
  expect(saved.measurements![9999].source).toBe("測".repeat(200));
  expect(errors).toEqual([]);
});
test("perfil técnico, presupuesto parcial, deshacer e informe PDF nativo", async () => {
  test.setTimeout(120000);
  await page
    .getByRole("tab", { name: "Revisión técnica", exact: true })
    .click();
  await page
    .getByLabel("Presupuesto PoE por switch de acceso", { exact: true })
    .fill("0");
  await expect(
    page
      .getByRole("heading", {
        name: "Presupuesto PoE insuficiente",
        exact: true,
      })
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(
    page.getByLabel("Presupuesto PoE por switch de acceso", { exact: true }),
  ).toHaveValue("185");
  await page.getByRole("tab", { name: "Presupuesto", exact: true }).click();
  await expect(page.locator(".quote-status")).toContainText(
    "Presupuesto parcial",
  );
  await page.getByLabel("Impuestos", { exact: true }).fill("21");
  await page
    .getByLabel("Precio de Gateway / firewall", { exact: true })
    .fill("100");
  await expect(page.locator(".quote-status strong")).toContainText("133,10");
  await page.getByLabel("Horas de instalación", { exact: true }).fill("1.5");
  await page.getByLabel("Precio por hora", { exact: true }).fill("40");
  await expect(page.locator(".quote-status strong")).toContainText("212,96");
  await mkdir("output/pdf", { recursive: true });
  const pdf = path.resolve("output/pdf/retech-campus-norte.pdf");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pdf);
  await page
    .getByRole("button", { name: "Informe PDF", exact: true })
    .first()
    .click();
  await expect(page.getByRole("status")).toContainText("Informe PDF guardado", {
    timeout: 30000,
  });
  const bytes = await readFile(pdf);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(20000);
  const plan = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("retech-project")!),
  );
  await writeFile(
    "output/pdf/retech-campus-norte.html",
    buildReportHtml(plan),
    "utf8",
  );
  await page.screenshot({ path: "artifacts/budget-desktop.png" });
  expect(errors).toEqual([]);
});
test("planos de fondo locales y biblioteca sobreviven al reinicio", async () => {
  await page.getByRole("tab", { name: "Editor 2D", exact: true }).click();
  await page
    .getByRole("button", { name: "Vincular plano", exact: true })
    .click();
  await page
    .getByLabel("Subir planos", { exact: true })
    .setInputFiles({
      name: "referencia.png",
      mimeType: "image/png",
      buffer: buildingFloorPng(),
    });
  await expect(page.getByTestId("floor-plan-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Guardar referencias", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Planos vinculados" }),
  ).toContainText("Planos vinculados");
  await expect(page.locator(".floor-editor svg image")).toBeVisible();
  const plan = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("retech-project")!),
  );
  expect(plan.floorPlanReferences[0].assetId).toMatch(/^[a-f0-9]{64}$/);
  expect(plan.floorPlanReferences[0].data).toBeUndefined();
  await expect
    .poll(() =>
      page.evaluate(() => window.retech!.listProjects().then((p) => p.length)),
    )
    .toBe(1);
  await page
    .getByRole("button", { name: "Biblioteca de proyectos", exact: true })
    .click();
  await expect(page.locator(".library-project")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Abrir estado actual", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Proyecto recuperado" }),
  ).toContainText("Proyecto recuperado");
  await app.close();
  await launch();
  await page.getByRole("tab", { name: "Editor 2D", exact: true }).click();
  await expect(page.locator(".floor-editor svg image")).toBeVisible();
  expect(
    await page.locator(".floor-editor svg image").getAttribute("href"),
  ).toMatch(/^data:image\/png;base64,/);
  expect(errors).toEqual([]);
});

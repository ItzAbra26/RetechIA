import { test, expect, _electron as electron } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { mkdtemp, readFile, rm, readdir, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import type { Brief } from "../src/domain/types";
import { createLocalDesign } from "../src/domain/planner";

let app: ElectronApplication;
let page: Page;
let profile: string;
let errors: string[];
test.beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), "retech-ui-"));
  errors = [];
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  env.RETECH_USER_DATA = profile;
  env.RETECH_HEADLESS = "1";
  delete env.ELECTRON_RUN_AS_NODE;
  if (process.env.RETECH_E2E_DEV) env.RETECH_DEV_URL = "http://127.0.0.1:5173";
  else delete env.RETECH_DEV_URL;
  app = await electron.launch({
    args: [".", "--enable-unsafe-swiftshader"],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(
    page.getByRole("dialog", { name: "Tu IA. Tu espacio de trabajo." }),
  ).toBeVisible();
});
test.afterEach(async () => {
  await app?.close();
  if (path.basename(profile).startsWith("retech-ui-"))
    await rm(profile, { recursive: true, force: true });
});

test("workspace real: WebGL, capas, selección, inventario, proyecto y exportación", async () => {
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator("[data-scene-label]").first()).toBeVisible();
  const metrics = await page.locator("canvas").evaluate((element) => {
    const c = element as HTMLCanvasElement;
    const gl = c.getContext("webgl2");
    return { width: c.width, height: c.height, gpu: !!gl };
  });
  expect(metrics.gpu).toBe(true);
  expect(metrics.width).toBeGreaterThan(300);
  await page.getByRole("button", { name: "00 Planta baja" }).click();
  await page.getByLabel("Cableado de red", { exact: true }).uncheck();
  await page.getByLabel("Flujo de datos", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Planta", exact: true }).click();
  await page.getByRole("button", { name: "Isométrica", exact: true }).click();
  await page.getByLabel("Cableado de red", { exact: true }).check();
  await page
    .getByRole("button", { name: "Edificio completo", exact: false })
    .click();
  await page.getByLabel("Separar plantas", { exact: true }).check();
  await page.getByLabel("Separar plantas", { exact: true }).uncheck();
  await page.getByRole("tab", { name: "Equipamiento" }).click();
  await page.getByLabel("Buscar equipo").fill("PC 01");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Ver en 3D" }).first().click();
  await expect(
    page.getByRole("heading", { name: "Detalle del equipo" }),
  ).toBeVisible();
  await expect(page.locator(".device-details")).toContainText("Dirección IP");
  await page.getByRole("button", { name: "Deseleccionar equipo" }).click();
  await page
    .getByRole("button", { name: "Edificio completo", exact: false })
    .click();
  await page.getByRole("button", { name: "00 Planta baja" }).click();
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/studio-desktop.png" });
  await page.getByRole("tab", { name: "Plan de red" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await page.getByRole("tab", { name: "Documentación", exact: true }).click();
  await expect(page.locator(".document-preview pre")).toContainText(
    "Proyecto de instalación",
  );
  const file = path.join(profile, "saved.retech.json");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, file);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Proyecto guardado");
  const saved = JSON.parse(await readFile(file, "utf8"));
  expect(saved.devices.length).toBeGreaterThan(58);
  expect(saved.brief.name).toBe("Campus Norte");
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, profile);
  await page.getByRole("button", { name: "Exportar proyecto" }).click();
  await expect(page.getByRole("status")).toContainText("Paquete exportado");
  const bundle = (await readdir(profile)).find((f) =>
    f.startsWith("ReTech-IA-"),
  )!;
  expect(
    await readFile(path.join(profile, bundle, "INSTALACION.md"), "utf8"),
  ).toContain("Campus Norte");
  expect(
    await readFile(
      path.join(profile, bundle, "config/router-routeros7.rsc"),
      "utf8",
    ),
  ).toContain("vlan100");
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [target],
    });
  }, file);
  await page
    .getByRole("button", { name: "Abrir proyecto", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Proyecto abierto");
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1080, 720),
  );
  await expect(page.locator(".scene-panel")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.querySelector(".app-shell")!.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1500, 980),
  );
  expect(errors).toEqual([]);
});

test("conexión compatible + asistente + generación HTTP real y geometría validada", async () => {
  let received: Brief | undefined;
  let attempts = 0;
  let repaired = false;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    const prompt = body.messages[1].content;
    let text = '{"ok":true}';
    if (prompt.includes("JSON del brief:")) {
      received = JSON.parse(
        prompt.split("JSON del brief:\n")[1].split("\n")[0],
      );
      const design = createLocalDesign(received!);
      attempts++;
      if (attempts === 1) design.rooms[0].width = 999;
      else repaired = prompt.includes("error a resolver");
      text = JSON.stringify({
        ...design,
        summary: "Distribución propuesta por el proveedor de prueba.",
      });
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [{ message: { content: text }, finish_reason: "stop" }],
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const address = server.address() as { port: number };
    await page.getByRole("button", { name: "API compatible / local" }).click();
    await page.getByLabel("Modelo", { exact: true }).fill("test-model");
    await page
      .getByLabel("URL base de la API")
      .fill(`http://127.0.0.1:${address.port}/v1`);
    await page.getByRole("button", { name: "Probar conexión" }).click();
    await expect(page.getByRole("status")).toContainText("Conexión correcta");
    await page.getByRole("button", { name: "Guardar conexión" }).click();
    await expect(
      page.getByRole("dialog", { name: "Diseña tu próximo espacio" }),
    ).toBeVisible();
    await page.getByLabel("Nombre del proyecto").fill("Sede Granada");
    await page
      .getByLabel("Describe el edificio")
      .fill(
        "Oficina de tres plantas con recepción y servidores abajo. Administración en planta baja, desarrollo y dirección en la primera; sala técnica y reuniones en la superior.",
      );
    await page.getByLabel("Plantas", { exact: true }).selectOption("3");
    await page.getByLabel("Ancho por planta").fill("36");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Equipos departamento 1").fill("10");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Reserva de crecimiento").fill("30");
    await page.getByLabel("Servidores previstos").fill("4");
    await page.getByLabel("Puntos Wi-Fi por planta").fill("2");
    await page.getByRole("button", { name: "Generar con IA" }).click();
    await expect(
      page.getByRole("heading", { name: "Sede Granada", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".source-badge")).toHaveText("Generado con IA");
    expect(attempts).toBe(2);
    expect(repaired).toBe(true);
    expect(received?.floors).toBe(3);
    expect(received?.departments[0].hosts).toBe(10);
    const plan = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("retech-project")!),
    );
    expect(plan.source).toBe("ai");
    expect(
      plan.devices.filter((d: { type: string }) => d.type === "computer"),
    ).toHaveLength(40);
    expect(
      plan.design.rooms.some((r: { floor: number }) => r.floor === 2),
    ).toBe(true);
    expect(plan.brief.growthPercent).toBe(30);
    expect(
      plan.devices.filter((d: { type: string }) => d.type === "server"),
    ).toHaveLength(4);
    expect(
      plan.devices.filter((d: { type: string }) => d.type === "ap"),
    ).toHaveLength(6);
    await page
      .getByRole("button", { name: "Configuración IA", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Eliminar conexión guardada" })
      .click();
    await expect(
      page.getByRole("button", { name: "Conectar mi IA" }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.retech!.getSettings())).toBe(null);
    expect(errors).toEqual([]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("validación conserva proyecto y requisitos del asistente tras error", async () => {
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("button", { name: "Nuevo diseño", exact: true }).click();
  await page.getByLabel("Nombre del proyecto").fill("Proyecto a revisar");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Red IPv4 base").fill("192.168.10.0/30");
  await page.getByRole("button", { name: "Diseño local", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no tiene espacio");
  await expect(
    page.getByRole("dialog", { name: "Diseña tu próximo espacio" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /El edificio/ }).click();
  await expect(page.getByLabel("Nombre del proyecto")).toHaveValue(
    "Proyecto a revisar",
  );
  await expect(
    page.getByRole("heading", { name: "Campus Norte", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  expect(errors).toEqual([]);
});

import { test, expect, _electron as electron } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Plan } from "../src/domain/types";
import { predictCoverage, predictSignal } from "../src/domain/rf";
import { moveDevice } from "../src/domain/edits";
import { createLocalDesign, createPlan } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";

let app: ElectronApplication | undefined;
let page: Page;
let profile: string;
let errors: string[];
test.beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), "retech-coverage-"));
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
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(
    page.getByRole("dialog", { name: "Tu IA. Tu espacio de trabajo." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("tab", { name: "Cobertura Wi-Fi", exact: true }).click();
  await page
    .getByLabel("Planta de cobertura", { exact: true })
    .selectOption("0");
  await expect(page.getByTestId("coverage-panel")).toBeVisible();
});
test.afterEach(async () => {
  try {
    await app?.close();
  } finally {
    app = undefined;
    if (profile && path.basename(profile).startsWith("retech-coverage-"))
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 12,
        retryDelay: 250,
      });
  }
});
async function storedPlan() {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem("retech-project")!) as Plan,
  );
}

test("mapa preliminar y tabla con teclado; importa dos medidas de usuario sin habilitar una calibración insuficiente", async () => {
  const panel = page.getByTestId("coverage-panel");
  await expect(
    panel.getByText("Estimación preliminar", { exact: true }),
  ).toBeVisible();
  await expect(panel.getByTestId("coverage-map")).toBeVisible();
  const original = await storedPlan();
  const expected = predictCoverage(original, 0);
  const expectedPercent = new Intl.NumberFormat("es-ES", {
    maximumFractionDigits: 1,
  }).format(expected.coveragePercent!);
  await expect(panel.getByTestId("coverage-percent")).toHaveText(
    `${expectedPercent} %`,
  );
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/coverage-desktop.png" });
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1080, 900),
  );
  await page.waitForFunction(() => window.innerWidth <= 1080);
  await page.screenshot({ path: "artifacts/coverage-1080.png" });
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1500, 980),
  );
  await page.waitForFunction(() => window.innerWidth > 1300);
  expect(expected.cells.length).toBeGreaterThan(100);
  await panel
    .getByRole("button", { name: "Página RF siguiente", exact: true })
    .click();
  await expect(panel.locator(".coverage-table tbody tr").first()).toContainText(
    "Celda 101",
  );
  const inspect = panel.getByRole("button", {
    name: "Inspeccionar celda 101",
    exact: true,
  });
  await inspect.focus();
  await page.keyboard.press("Enter");
  await expect(panel.locator(".coverage-inspection")).toContainText(
    "Estimación del modelo",
  );
  const expectedRssi = new Intl.NumberFormat("es-ES", {
    maximumFractionDigits: 1,
  }).format(expected.cells[100].rssiDbm);
  await expect(panel.locator(".coverage-inspection")).toContainText(
    `${expectedRssi} dBm`,
  );
  await panel
    .getByLabel("Importar mediciones CSV", { exact: true })
    .setInputFiles({
      name: "mediciones-usuario.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("x,z,floor,rssi\n2,3,1,-62\n6,8,1,-68\n"),
    });
  await expect(panel.locator(".coverage-message")).toContainText(
    "2 mediciones importadas",
  );
  await expect(panel.locator(".coverage-table tbody tr")).toHaveCount(2);
  await expect(panel.locator(".coverage-table")).toContainText(
    "mediciones-usuario.csv",
  );
  await expect(
    panel.getByRole("button", {
      name: "Calibrar desfase con mediciones",
      exact: true,
    }),
  ).toBeDisabled();
  const saved = await storedPlan();
  expect(saved.measurements).toHaveLength(2);
  const ap = saved.devices.find((device) => device.type === "ap")!;
  expect(saved.measurements![0]).toMatchObject({
    floor: 0,
    x: 2,
    z: 3,
    rssiDbm: -62,
    source: "mediciones-usuario.csv",
    apId: ap.id,
    apX: ap.x,
    apZ: ap.z,
    apFloor: ap.floor,
  });
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/coverage-measurements.png" });
  await panel
    .locator(".coverage-map-card")
    .screenshot({ path: "artifacts/coverage-map.png" });
  await panel.locator(".coverage-method > summary").click();
  await expect(panel.locator(".coverage-method code")).toBeVisible();
  await panel
    .locator(".coverage-method")
    .screenshot({ path: "artifacts/coverage-method.png" });
  expect(errors).toEqual([]);
});

test("calibra con partición reservada, conserva ajuste al cambiar umbral y excluye las mediciones tras mover un AP", async () => {
  test.setTimeout(150000);
  const panel = page.getByTestId("coverage-panel");
  const original = await storedPlan();
  const ap = original.devices.find(
    (device) => device.type === "ap" && device.floor === 0,
  )!;
  const points = [
    [2, 3],
    [5, 4],
    [8, 9],
    [12, 14],
    [15, 18],
  ];
  const csv =
    "x,z,floor,rssi,apId\n" +
    points
      .map(
        ([x, z]) =>
          `${x},${z},1,${(predictSignal(original, ap.id, { floor: 0, x, z }) + 8).toFixed(3)},${ap.id}`,
      )
      .join("\n");
  await panel
    .getByLabel("Importar mediciones CSV", { exact: true })
    .setInputFiles({
      name: "campana-cinco-puntos.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  await expect(panel.locator(".coverage-message")).toContainText(
    "5 mediciones importadas",
  );
  await panel
    .getByRole("button", {
      name: "Calibrar desfase con mediciones",
      exact: true,
    })
    .click();
  const result = panel.getByTestId("coverage-calibration");
  await expect(result).toBeVisible();
  await expect(result).toContainText(
    "4 puntos de entrenamiento · 1 de validación",
  );
  await expect(result).toContainText("MAE antes: 8 dB");
  await expect(result).toContainText("MAE después: 0 dB");
  await expect(result).toContainText("no un estudio independiente");
  await result.screenshot({ path: "artifacts/coverage-calibration.png" });
  await expect
    .poll(async () => (await storedPlan()).rf?.calibrationOffsetDb ?? 0)
    .toBeCloseTo(8, 2);
  await panel
    .getByLabel("Objetivo de señal (dBm)", { exact: true })
    .fill("-72");
  await panel
    .getByRole("button", { name: "Aplicar parámetros", exact: true })
    .click();
  expect((await storedPlan()).rf?.calibrationOffsetDb).toBeCloseTo(8, 2);
  await expect(result).toBeVisible();
  const calibrated = await storedPlan();
  let target: { x: number; z: number } | undefined;
  for (const [dx, dz] of [
    [0.25, 0],
    [-0.25, 0],
    [0, 0.25],
    [0, -0.25],
    [0.5, 0.5],
  ]) {
    try {
      moveDevice(calibrated, ap.id, ap.x + dx, ap.z + dz);
      target = { x: ap.x + dx, z: ap.z + dz };
      break;
    } catch {
      /* Try a free position in the same room. */
    }
  }
  expect(target).toBeDefined();
  await page.getByRole("tab", { name: "Editor 2D", exact: true }).click();
  await page.getByLabel("Planta del editor", { exact: true }).selectOption("0");
  const editor = page.getByTestId("floor-editor");
  await editor
    .getByLabel("Seleccionar equipo del plano", { exact: true })
    .selectOption(ap.id);
  await editor
    .getByLabel("Posición X del equipo", { exact: true })
    .fill(String(target!.x));
  await editor
    .getByLabel("Posición Z del equipo", { exact: true })
    .fill(String(target!.z));
  await editor
    .getByRole("button", { name: "Aplicar posición", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await storedPlan()).devices.find((device) => device.id === ap.id)!.x,
    )
    .toBeCloseTo(target!.x, 5);
  await page.getByRole("tab", { name: "Cobertura Wi-Fi", exact: true }).click();
  await expect(panel.locator(".coverage-stale-notice")).toContainText(
    "5 mediciones fuera de la configuración actual",
  );
  await expect(panel.locator(".coverage-stale-notice")).toContainText(
    "se conserva como hipótesis",
  );
  await expect(panel.locator(".coverage-comparison")).toContainText(
    "MAE Sin datos",
  );
  await expect(
    panel.getByRole("button", {
      name: "Calibrar desfase con mediciones",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(panel.getByTestId("coverage-calibration")).toHaveCount(0);
  expect((await storedPlan()).rf?.calibrationOffsetDb).toBeCloseTo(8, 2);
  await panel
    .getByRole("button", { name: "Borrar mediciones (5)", exact: true })
    .click();
  await expect
    .poll(async () => (await storedPlan()).measurements?.length ?? 0)
    .toBe(0);
  expect((await storedPlan()).rf?.calibrationOffsetDb).toBe(0);
  await page.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect
    .poll(async () => (await storedPlan()).measurements?.length ?? 0)
    .toBe(5);
  expect((await storedPlan()).rf?.calibrationOffsetDb).toBeCloseTo(8, 2);
  await panel.getByLabel("Banda RF", { exact: true }).selectOption("2.4");
  await panel
    .getByRole("button", { name: "Aplicar parámetros", exact: true })
    .click();
  await expect.poll(async () => (await storedPlan()).rf?.band).toBe("2.4");
  expect((await storedPlan()).rf?.calibrationOffsetDb).toBe(0);
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/coverage-stale-measurements.png" });
  expect(errors).toEqual([]);
});

test("sin AP: muestra ausencia de estimación y no convierte el valor centinela en cobertura medida", async () => {
  const brief = { ...sampleBrief, name: "Edificio sin Wi-Fi", wifi: false };
  const noWifi = createPlan(brief, createLocalDesign(brief), "local");
  const file = path.join(profile, "sin-wifi.retech.json");
  await writeFile(file, JSON.stringify(noWifi));
  await app!.evaluate(({ dialog }, filename) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [filename],
    });
  }, file);
  await page
    .getByRole("button", { name: "Abrir proyecto", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: brief.name, exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Cobertura Wi-Fi", exact: true }).click();
  const panel = page.getByTestId("coverage-panel");
  await expect(panel.getByTestId("coverage-percent")).toHaveText(
    "Sin estimación",
  );
  await expect(
    panel.getByText("No hay puntos de acceso en este proyecto.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(panel.getByTestId("coverage-map")).toHaveCount(0);
  await expect(panel.locator(".coverage-table")).toContainText(
    "No hay predicciones sin puntos de acceso.",
  );
  await expect(
    panel.getByRole("button", { name: "Importar CSV", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

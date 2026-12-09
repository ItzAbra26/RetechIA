// NSIS portable is a launcher, so inspect its Chromium child through CDP.
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkProfessionalFeatures } from "./professional-features-smoke.mjs";

const packageInfo = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const executable = path.resolve(
  process.argv[2] || `release/ReTech.IA-${packageInfo.version}-portable.exe`,
);
const screenshot = path.resolve(
  process.argv[3] || "release/portable-smoke.png",
);
const profile = await mkdtemp(path.join(tmpdir(), "retech-portable-smoke-"));
const portServer = createServer();
await new Promise((resolve) => portServer.listen(0, "127.0.0.1", resolve));
const port = portServer.address().port;
await new Promise((resolve) => portServer.close(resolve));
const env = { ...process.env, RETECH_USER_DATA: profile, RETECH_HEADLESS: "1" };
delete env.RETECH_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(
  executable,
  [`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1"],
  { env, stdio: "ignore", windowsHide: true },
);
let exited = false;
child.on("exit", () => {
  exited = true;
});
let processError;
child.on("error", (error) => {
  processError = error;
});
let browser;
try {
  for (let attempt = 0; attempt < 480; attempt++) {
    if (processError) throw processError;
    if (exited)
      throw new Error(
        "El ejecutable portable terminó antes de abrir la interfaz.",
      );
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        break;
      }
    } catch {
      /* The native launcher is extracting Electron. */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!browser)
    throw new Error(
      "No se pudo conectar con el escritorio portable tras 120 segundos.",
    );
  const context = browser.contexts()[0];
  const page = context.pages()[0] || (await context.waitForEvent("page"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(
    page.getByRole("heading", { name: "Tu IA. Tu espacio de trabajo." }),
  ).toBeVisible({ timeout: 30000 });
  if (
    (await page.evaluate(() => typeof window.retech?.generate)) !== "function"
  )
    throw new Error("No se cargó el puente nativo de Electron.");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await page.waitForFunction(
    () => document.querySelector("canvas")?.getContext("webgl2") !== null,
  );
  await page.getByRole("tab", { name: "Plan de red", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByRole("tab", { name: "Vista 3D", exact: true }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await mkdir(path.dirname(screenshot), { recursive: true });
  await checkProfessionalFeatures(page);
  await page.screenshot({ path: screenshot });
  if (process.env.RETECH_TEST_FLOOR_PLANS === "1") {
    const { twoPageBuildingPdf } = await import("./fixtures/floor-plans.ts");
    await page.getByRole("button", { name: "Nuevo diseño", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Diseña tu próximo espacio" })).toBeVisible();
    await page.getByLabel("Subir planos", { exact: true }).setInputFiles({ name: "edificio.pdf", mimeType: "application/pdf", buffer: twoPageBuildingPdf() });
    const cards = page.getByTestId("floor-plan-card");
    await expect(cards).toHaveCount(1, { timeout: 30000 });
    const card = cards.nth(0);
    const preview = card.getByAltText("Plano edificio.pdf", { exact: true });
    await expect(preview).toBeVisible({ timeout: 30000 });
    await expect(preview).toHaveJSProperty("complete", true);
    const firstPage = await preview.getAttribute("src");
    expect(firstPage).toMatch(/^data:image\/(png|jpeg);base64,/);
    await card.getByLabel("Página de edificio.pdf", { exact: true }).selectOption("2");
    await expect(card.getByLabel("Página de edificio.pdf", { exact: true })).toHaveValue("2");
    await expect.poll(() => preview.getAttribute("src"), { timeout: 30000 }).not.toBe(firstPage);
    await expect(preview).toHaveJSProperty("complete", true);
    const floorPlanScreenshot = path.join(path.dirname(screenshot), "portable-floor-plan-smoke.png");
    await page.screenshot({ path: floorPlanScreenshot });
    console.log(`PASS portable PDF worker: two-page import and distinct page rasters inside packaged ASAR.`);
    console.log(`Floor plan screenshot: ${floorPlanScreenshot}`);
  }
  if (errors.length) throw new Error(`Errores renderer: ${errors.join("; ")}`);
  console.log(`PASS portable launcher and UI: ${executable}`);
  console.log(`Screenshot: ${screenshot}`);
  await page.close();
} finally {
  if (browser) await browser.close().catch(() => {});
  for (let attempt = 0; attempt < 40 && !exited; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  if (!exited && child.pid) {
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
    await new Promise((resolve) => killer.on("exit", resolve));
  }
  if (path.basename(profile).startsWith("retech-portable-smoke-"))
    await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

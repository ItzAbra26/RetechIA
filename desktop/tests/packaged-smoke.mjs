import { _electron as electron, expect } from "@playwright/test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { checkProfessionalFeatures } from "./professional-features-smoke.mjs";

const executablePath = path.resolve(
  process.argv[2] || "release/win-unpacked/ReTech.IA.exe",
);
const screenshotPath = path.resolve(
  process.argv[3] || "release/packaged-smoke.png",
);
const profile = await mkdtemp(path.join(tmpdir(), "retech-packaged-smoke-"));
const env = { ...process.env, RETECH_USER_DATA: profile, RETECH_HEADLESS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
delete env.RETECH_DEV_URL;
let application;
try {
  application = await electron.launch({ executablePath, env, timeout: 90000 });
  const window = await application.firstWindow();
  const errors = [];
  window.on("pageerror", (error) => errors.push(error.message));
  await expect(
    window.getByRole("heading", { name: "Tu IA. Tu espacio de trabajo." }),
  ).toBeVisible({ timeout: 30000 });
  await expect(
    window.getByRole("button", { name: "Probar conexión" }),
  ).toBeVisible();
  await window.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(window.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(window.locator("canvas")).toBeVisible();
  await window.waitForFunction(
    () => document.querySelector("canvas")?.getContext("webgl2") !== null,
  );
  await window.getByRole("tab", { name: "Plan de red", exact: true }).click();
  await expect(window.getByRole("table")).toBeVisible();
  await window.getByRole("tab", { name: "Vista 3D", exact: true }).click();
  await expect(window.locator("canvas")).toBeVisible();
  await mkdir(path.dirname(screenshotPath), { recursive: true });
  await checkProfessionalFeatures(window);
  await window.screenshot({ path: screenshotPath });
  if (errors.length) throw new Error(`Errores renderer: ${errors.join("; ")}`);
  console.log(`PASS packaged UI: ${executablePath}`);
  console.log(`Screenshot: ${screenshotPath}`);
} finally {
  if (application) await application.close();
  if (path.basename(profile).startsWith("retech-packaged-smoke-"))
    await rm(profile, { recursive: true, force: true, maxRetries:12, retryDelay:250 });
}

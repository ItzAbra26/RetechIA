// Main/preload smoke in an isolated profile; no customer key or provider is used.
import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const profile = await mkdtemp(path.join(tmpdir(), "retech-electron-smoke-"));
const design = {
  summary: "Prueba",
  assumptions: [],
  rooms: [
    {
      id: "test",
      name: "Test",
      type: "office",
      floor: 0,
      x: 0,
      z: 0,
      width: 6,
      depth: 6,
    },
  ],
};
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const text = body.messages[1].content.includes("brief")
    ? JSON.stringify(design)
    : '{"ok":true}';
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: "stop" }],
    }),
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
const env = { ...process.env, RETECH_USER_DATA: profile, RETECH_HEADLESS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
delete env.RETECH_DEV_URL;
let app;
async function loadSmokeDocument(application) {
  const page = await application.firstWindow();
  // Let the initial navigation finish before substituting the smoke document.
  // Otherwise Chromium can abort the second navigation while app.loadURL is pending.
  await page.waitForLoadState("domcontentloaded");
  await application.evaluate(
    async ({ app: instance, protocol, BrowserWindow }) => {
      await instance.whenReady();
      // Only this smoke replaces assets with an empty document to isolate main/preload.
      protocol.unhandle("retech");
      protocol.handle(
        "retech",
        () =>
          new Response(
            "<!doctype html><html><head><title>Smoke</title></head><body>Smoke</body></html>",
            { headers: { "content-type": "text/html" } },
          ),
      );
      await BrowserWindow.getAllWindows()[0].loadURL("retech://app/index.html");
    },
  );
  return page;
}
try {
  app = await electron.launch({
    args: ["."],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  let win = await loadSmokeDocument(app);
  const prefs = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),
  );
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.sandbox, true);
  assert.equal(await win.evaluate(() => typeof window.require), "undefined");
  assert.equal(
    await win.evaluate(() => typeof window.retech.generate),
    "function",
  );
  const secret = "smoke-key-do-not-echo";
  const status = await win.evaluate(
    ({ baseUrl, secret }) =>
      window.retech.saveSettings({
        provider: "compatible",
        baseUrl,
        model: "smoke-model",
        apiKey: secret,
        remember: true,
      }),
    { baseUrl, secret },
  );
  assert.equal(status.hasKey, true);
  assert.equal(status.remembered, true);
  assert.equal("apiKey" in status, false);
  const saved = await readFile(path.join(profile, "ai-settings.json"), "utf8");
  assert.equal(saved.includes(secret), false);
  assert.equal(typeof JSON.parse(saved).encryptedKey, "string");
  assert.equal(
    (await win.evaluate(() => window.retech.testConnection())).ok,
    true,
  );
  assert.deepEqual(
    await win.evaluate(() =>
      window.retech.generate({
        name: "Smoke",
        floors: 1,
        width: 12,
        depth: 12,
      }),
    ),
    design,
  );
  await assert.rejects(
    win.evaluate(() =>
      window.retech.exportBundle([{ path: "../escape", content: "bad" }]),
    ),
    /permitida/,
  );
  const projectFile = path.join(profile, "test.retech.json");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, projectFile);
  const plan = {
    version: 1,
    id: "smoke",
    source: "local",
    brief: { name: "Smoke" },
    design,
    devices: [],
    links: [],
    subnets: [],
  };
  assert.equal(
    await win.evaluate((value) => window.retech.saveProject(value), plan),
    true,
  );
  assert.deepEqual(JSON.parse(await readFile(projectFile, "utf8")), plan);
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, profile);
  const bundlePath = await win.evaluate(() =>
    window.retech.exportBundle([{ path: "config/test.txt", content: "ok" }]),
  );
  assert.equal(
    await readFile(path.join(bundlePath, "config/test.txt"), "utf8"),
    "ok",
  );
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, projectFile);
  assert.deepEqual(await win.evaluate(() => window.retech.openProject()), plan);
  await app.close();
  app = await electron.launch({
    args: ["."],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  win = await loadSmokeDocument(app);
  const restored = await win.evaluate(() => window.retech.getSettings());
  assert.equal(restored.remembered, true);
  assert.equal(restored.hasKey, true);
  assert.equal("apiKey" in restored, false);
  assert.equal(
    (await win.evaluate(() => window.retech.testConnection())).ok,
    true,
  );
  await win.evaluate(() => window.retech.clearSettings());
  assert.equal(await win.evaluate(() => window.retech.getSettings()), null);
  assert.equal((await readdir(profile)).includes("ai-settings.json"), false);
  console.log(
    "PASS Electron smoke: sandbox, preload, encrypted settings restored after restart, real mock inference, safe export, project round-trip.",
  );
} finally {
  if (app) await app.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  // This path is created exclusively by mkdtemp above, never a caller-controlled path.
  if (path.basename(profile).startsWith("retech-electron-smoke-"))
    await rm(profile, { recursive: true, force: true });
}

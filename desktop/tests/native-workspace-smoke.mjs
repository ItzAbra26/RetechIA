// Verifies main/preload workspace and PDF APIs in an isolated, hidden Electron profile.
import { _electron as electron } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { buildingFloorPng } from "./fixtures/floor-plans.ts";

const profile = await mkdtemp(path.join(tmpdir(), "retech-native-workspace-"));
const env = { ...process.env, RETECH_USER_DATA: profile, RETECH_HEADLESS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
delete env.RETECH_DEV_URL;
let requests = 0;
const server = createServer((_request, response) => {
  requests++;
  response.writeHead(200);
  response.end("should-not-be-requested");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const outbound = `http://127.0.0.1:${server.address().port}/exfil`;
let app;
async function document(application) {
  const page = await application.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await application.evaluate(async ({ protocol, BrowserWindow }) => {
    protocol.unhandle("retech");
    protocol.handle(
      "retech",
      () =>
        new Response(
          "<!doctype html><html><body>Workspace smoke</body></html>",
          { headers: { "content-type": "text/html" } },
        ),
    );
    await BrowserWindow.getAllWindows()[0].loadURL("retech://app/index.html");
  });
  return page;
}
try {
  app = await electron.launch({
    args: ["."],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  let page = await document(app);
  const image = {
    id: "floor-one",
    name: "building.pdf",
    floor: 0,
    width: 320,
    height: 240,
    page: 1,
    reference: "32 m façade",
    mimeType: "image/png",
    data: buildingFloorPng().toString("base64"),
  };
  const references = await page.evaluate(
    (value) => window.retech.storeFloorPlans([value]),
    image,
  );
  assert.match(references[0].assetId, /^[a-f0-9]{64}$/);
  assert.equal("data" in references[0], false);
  assert.deepEqual(
    await page.evaluate(
      (id) => window.retech.loadFloorPlanAsset(id),
      references[0].assetId,
    ),
    { data: image.data, mimeType: "image/png" },
  );
  await assert.rejects(
    page.evaluate(() => window.retech.loadFloorPlanAsset("../outside")),
    /referencia/,
  );
  const plan = {
    version: 1,
    id: "Sede Málaga / α",
    createdAt: "2026-11-26T00:00:00.000Z",
    source: "local",
    brief: { name: "Sede Málaga", floors: 2 },
    design: { rooms: [], summary: "Smoke", assumptions: [] },
    devices: [],
    links: [],
    subnets: [],
    warnings: [],
    floorPlanReferences: references,
    budget: { currency: "EUR", notes: "Preservar presupuesto", laborRate: 40 },
    edits: { devicePlacements: [], cableRoutes: [] },
  };
  await page.evaluate((value) => window.retech.autosaveProject(value), plan);
  assert.deepEqual(
    await page.evaluate(
      (id) => window.retech.loadWorkspaceProject(id),
      plan.id,
    ),
    plan,
  );
  assert.equal(
    (await page.evaluate(() => window.retech.listProjects()))[0].name,
    plan.brief.name,
  );
  const revisions = await page.evaluate(
    (id) => window.retech.listRevisions(id),
    plan.id,
  );
  assert.equal(revisions.length, 1);
  await page.evaluate((value) => window.retech.autosaveProject(value), {
    ...plan,
    brief: { ...plan.brief, name: "Editado" },
  });
  assert.deepEqual(
    await page.evaluate(
      ({ id, revisionId }) => window.retech.restoreRevision(id, revisionId),
      { id: plan.id, revisionId: revisions[0].id },
    ),
    plan,
  );
  assert.equal(
    (await page.evaluate((id) => window.retech.listRevisions(id), plan.id))
      .length,
    2,
  );
  await app.close();
  app = await electron.launch({
    args: ["."],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  page = await document(app);
  assert.deepEqual(
    await page.evaluate(
      (id) => window.retech.loadWorkspaceProject(id),
      plan.id,
    ),
    plan,
  );
  assert.deepEqual(
    await page.evaluate(
      (id) => window.retech.loadFloorPlanAsset(id),
      references[0].assetId,
    ),
    { data: image.data, mimeType: "image/png" },
  );
  const pdfFile = path.join(profile, "report.pdf");
  await app.evaluate(({ dialog, app: instance }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    globalThis.reportWindows = [];
    instance.on("browser-window-created", (_event, win) => {
      const prefs = win.webContents.getLastWebPreferences();
      globalThis.reportWindows.push({
        javascript: prefs.javascript,
        sandbox: prefs.sandbox,
        nodeIntegration: prefs.nodeIntegration,
        preload: prefs.preload || "",
      });
    });
  }, pdfFile);
  const html = `<!doctype html><html><head><style>@page{size:A4;margin:12mm}body{font-family:Arial;color:#16365c}table{border-collapse:collapse}td{padding:12px;border:1px solid #aaa}@import url('${outbound}');</style></head><body><h1>Informe de red</h1><p>Sede Málaga — memoria de instalación.</p><svg width="200" height="80"><rect x="10" y="10" width="180" height="60" fill="#dbeafe"/><text x="30" y="45">Red del edificio</text></svg><table><tr><td>VLAN</td><td>10</td></tr></table><script>fetch('${outbound}');document.body.innerHTML='SCRIPT EXECUTED';</script><img src="${outbound}"><iframe src="${outbound}"></iframe></body></html>`;
  assert.equal(
    await page.evaluate(
      (value) => window.retech.exportReport(value, "Informe red"),
      html,
    ),
    true,
  );
  const pdf = await readFile(pdfFile);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 2000);
  assert.equal(requests, 0);
  const printWindows = await app.evaluate(() => globalThis.reportWindows);
  assert.equal(printWindows.length, 1);
  assert.deepEqual(printWindows[0], {
    javascript: false,
    sandbox: true,
    nodeIntegration: false,
    preload: "",
  });
  console.log(
    `PASS native workspace: autosave/library/revisions/restore and raster assets survive restart. PDF ${pdf.length} bytes, scripts disabled, zero network requests.`,
  );
} finally {
  if (app) await app.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  if (path.basename(profile).startsWith("retech-native-workspace-"))
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 250,
    });
}

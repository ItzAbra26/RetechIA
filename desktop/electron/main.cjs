"use strict";
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  net,
  safeStorage,
  session,
  Menu,
  nativeImage,
  screen,
} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const { isCLI, inspectCLI, resolveCLI } = require("./cli.cjs");
const { Operations } = require("./operations.cjs");
const { Maintenance } = require("./maintenance.cjs");
const {
  packProject,
  unpackProject,
  MAX_PACKAGE_BYTES,
} = require("./project-package.cjs");
const { Discovery } = require("./discovery.cjs");
const { EmbeddedRDP } = require("./embedded-rdp.cjs");
const { AssistantStore, askAssistant } = require("./assistant.cjs");
const {
  normalizeSettings,
  settingsStatus,
  generateDesign,
  testConnection,
  validateFloorPlans,
} = require("./providers.cjs");
const {
  validateProjectShape,
  validateBundle,
  prepareReportHTML,
} = require("./files.cjs");
const {
  Workspace,
  atomicWriteFile,
  MAX_PROJECT_BYTES,
} = require("./workspace.cjs");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "retech",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
if (process.env.RETECH_USER_DATA)
  app.setPath("userData", path.resolve(process.env.RETECH_USER_DATA));
app.setName("ReTech.IA");
const devUrl = process.env.RETECH_DEV_URL;
if (devUrl && !/^http:\/\/127\.0\.0\.1:5173\/?$/.test(devUrl))
  throw new Error("Dirección de desarrollo no permitida.");
let window;
let settings = null;
let generation = null;
let workspace;
let operations;
let discovery;
let embeddedRDP;
let assistantStore;
let assistantProject = null;
let exportingReport = false;
const configPath = () => path.join(app.getPath("userData"), "ai-settings.json");

async function canEncrypt() {
  return safeStorage.isAsyncEncryptionAvailable
    ? safeStorage.isAsyncEncryptionAvailable()
    : safeStorage.isEncryptionAvailable();
}
async function encrypt(value) {
  return safeStorage.encryptStringAsync
    ? safeStorage.encryptStringAsync(value)
    : safeStorage.encryptString(value);
}
async function decrypt(value) {
  if (!safeStorage.decryptStringAsync) return safeStorage.decryptString(value);
  const decrypted = await safeStorage.decryptStringAsync(value);
  // Current Electron returns { result, shouldReEncrypt }, unlike the sync API.
  return typeof decrypted === "string" ? decrypted : decrypted.result;
}

async function loadSettings() {
  try {
    const info = await fs.stat(configPath());
    if (info.size > 20000) return;
    const saved = JSON.parse(await fs.readFile(configPath(), "utf8"));
    let apiKey = "";
    if (saved.encryptedKey && (await canEncrypt())) {
      try {
        apiKey = await decrypt(Buffer.from(saved.encryptedKey, "base64"));
      } catch {
        /* Request a new key if Windows account or key store changed. */
      }
    }
    const candidate = { ...saved, apiKey, remember: Boolean(apiKey) };
    try {
      settings = normalizeSettings(candidate);
    } catch {
      // Preserve non-secret provider preferences when the session-only key has expired.
      const checked = normalizeSettings({
        ...candidate,
        apiKey: "validation-only",
      });
      settings = { ...checked, apiKey: "", remember: false };
    }
  } catch {
    settings = null;
  }
}

async function persistSettings(next) {
  let encryptedKey;
  if (next.remember && next.apiKey) {
    if (!(await canEncrypt()))
      throw new Error(
        "El cifrado del sistema no está disponible. Desactiva «Recordar clave» para usarla solo en esta sesión.",
      );
    encryptedKey = (await encrypt(next.apiKey)).toString("base64");
  }
  const saved = {
    provider: next.provider,
    model: next.model,
    baseUrl: next.baseUrl,
    ...(isCLI(next.provider) ? { cliPath: next.cliPath || "" } : {}),
    encryptedKey,
  };
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  const temporary = `${configPath()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(saved), {
    encoding: "utf8",
    mode: 0o600,
  });
  await fs.rename(temporary, configPath());
}

function assertSender(event) {
  if (
    !window ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  )
    throw new Error("Origen de petición no permitido.");
  const url = event.senderFrame.url;
  if (
    devUrl
      ? new URL(url).origin !== new URL(devUrl).origin
      : !url.startsWith("retech://app/")
  )
    throw new Error("Origen de petición no permitido.");
}
function handle(channel, action) {
  ipcMain.handle(channel, async (event, ...args) => {
    assertSender(event);
    return action(...args);
  });
}
function requireSettings() {
  if (!settings) throw new Error("Configura primero tu proveedor de IA.");
  return normalizeSettings(settings);
}

function checkedImages(input, floors = 6) {
  const images = validateFloorPlans(input, floors);
  for (const image of images) {
    const decoded = nativeImage.createFromBuffer(
      Buffer.from(image.data, "base64"),
    );
    const dimensions = decoded.getSize();
    if (
      decoded.isEmpty() ||
      dimensions.width !== image.width ||
      dimensions.height !== image.height
    )
      throw new Error(
        "No se pudo decodificar el plano o sus dimensiones no coinciden. Vuelve a importar una imagen PNG/JPEG válida.",
      );
  }
  return images;
}

async function exportReport(html, suggestedName) {
  const document = prepareReportHTML(html);
  if (exportingReport) throw new Error("Ya hay una exportación PDF en curso.");
  if (typeof suggestedName !== "string" || suggestedName.length > 200)
    throw new Error("El nombre del informe no es válido.");
  exportingReport = true;
  let printer;
  let printSession;
  let timeout;
  try {
    const filename = (
      suggestedName
        .replace(/[^\p{L}\p{N} ._-]/gu, "_")
        .replace(/\.+$/g, "")
        .slice(0, 100) || "Informe-ReTechIA"
    ).replace(/\.pdf$/i, "");
    const result = await dialog.showSaveDialog(window, {
      title: "Exportar informe PDF",
      defaultPath: `${filename}.pdf`,
      filters: [{ name: "Informe PDF", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) return false;
    printSession = session.fromPartition(`retech-report-${randomUUID()}`);
    printSession.setPermissionRequestHandler((_wc, _permission, callback) =>
      callback(false),
    );
    printSession.setPermissionCheckHandler(() => false);
    const url = `data:text/html;charset=UTF-8,${encodeURIComponent(document)}`;
    printSession.webRequest.onBeforeRequest((details, callback) => {
      const allowed =
        (details.resourceType === "mainFrame" && details.url === url) ||
        (details.resourceType === "image" &&
          /^data:image\//i.test(details.url)) ||
        (details.resourceType === "font" &&
          /^data:(font\/|application\/font)/i.test(details.url));
      callback({ cancel: !allowed });
    });
    printer = new BrowserWindow({
      show: false,
      width: 1000,
      height: 1400,
      parent: window,
      webPreferences: {
        session: printSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
        webSecurity: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    printer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    printer.webContents.on("will-navigate", (event) => event.preventDefault());
    printer.webContents.on("will-frame-navigate", (event) =>
      event.preventDefault(),
    );
    printer.webContents.on("will-redirect", (event) => event.preventDefault());
    const render = async () => {
      await printer.loadURL(url);
      const pdf = await printer.webContents.printToPDF({
        pageSize: "A4",
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        generateTaggedPDF: true,
        generateDocumentOutline: true,
        headerTemplate: "<span></span>",
        footerTemplate:
          '<div style="width:100%;font-family:Arial,sans-serif;font-size:8px;color:#64748b;display:flex;justify-content:space-between;padding:0 14mm;box-sizing:border-box"><span>ReTech.IA · Informe de infraestructura</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
        margins: {
          top: 12 / 25.4,
          bottom: 12 / 25.4,
          left: 12 / 25.4,
          right: 12 / 25.4,
        },
      });
      if (
        !pdf.length ||
        pdf.length > 100_000_000 ||
        pdf.subarray(0, 5).toString() !== "%PDF-"
      )
        throw new Error("No se pudo generar un informe PDF válido.");
      await atomicWriteFile(result.filePath, pdf);
      return true;
    };
    return await Promise.race([
      render(),
      new Promise((_resolve, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new Error(
                "La exportación PDF ha tardado demasiado. Reduce el tamaño del informe.",
              ),
            ),
          45000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    if (printer && !printer.isDestroyed()) printer.destroy();
    if (printSession) {
      printSession.webRequest.onBeforeRequest(null);
      await printSession.clearStorageData().catch(() => {});
    }
    exportingReport = false;
  }
}

function registerIPC() {
  handle("assistant:load", (projectId) => assistantStore.load(projectId));
  handle("assistant:save", (projectId, messages) =>
    assistantStore.save(projectId, messages),
  );
  handle("assistant:status", (projectId) => ({
    pending: assistantProject === projectId,
  }));
  handle("assistant:cancel", (projectId) => {
    if (assistantProject === projectId) generation?.abort();
  });
  handle("assistant:observations", async (projectId) => {
    const connections = await operations.list(projectId);
    return connections
      .flatMap((connection) => {
        const observation = operations.observations.get(connection.id);
        return observation
          ? [
              {
                connectionId: connection.id,
                label: connection.label,
                finishedAt: observation.finishedAt,
                exitCode: observation.exitCode,
                output: observation.output.slice(0, 24000),
                truncated: observation.output.length > 24000,
              },
            ]
          : [];
      })
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))
      .slice(0, 5);
  });
  handle("assistant:ask", async (input) => {
    if (generation)
      throw new Error("Hay otra consulta de IA en curso. Espera o cancélala.");
    if (typeof input?.projectId !== "string" || input.projectId.length > 100)
      throw new Error("Proyecto no válido.");
    const active = new AbortController();
    generation = active;
    assistantProject = input.projectId;
    try {
      const current = requireSettings();
      const userMessage = {
        id: randomUUID(),
        role: "user",
        text: input.question,
        at: new Date().toISOString(),
      };
      const conversation = [...(input.history || []), userMessage];
      if (conversation.length > 59)
        throw new Error(
          "Exporta o limpia la conversación antes de añadir más mensajes.",
        );
      await assistantStore.save(input.projectId, conversation);
      const response = await askAssistant(current, input, {
        signal: active.signal,
        connections: await operations.list(input.projectId),
      });
      await assistantStore.save(input.projectId, [...conversation, response]);
      return response;
    } finally {
      if (generation === active) generation = null;
      assistantProject = null;
    }
  });
  handle("remote:list", (projectId) => operations.list(projectId));
  handle("network:scan", (input) => discovery.scan(input));
  handle("network:snmp", (input) => discovery.snmp(input));
  handle("network:cancel", () => discovery.cancel());
  handle("remote:save", (input) => operations.save(input));
  handle("remote:remove", (id) => operations.remove(id));
  handle("remote:connect", (id) => operations.connect(id));
  handle("remote:trust", (id, fingerprint) =>
    operations.trust(id, fingerprint),
  );
  handle("remote:sessions", () => operations.listSessions());
  handle("remote:history", (id) => operations.history(id));
  handle("remote:write", (id, data) => operations.write(id, data));
  handle("remote:resize", (id, cols, rows) =>
    operations.resize(id, cols, rows),
  );
  handle("remote:disconnect", (id) => operations.disconnect(id));
  handle("remote:execute", (id, command, title) =>
    operations.execute(id, command, title),
  );
  handle("remote:diagnose", (id) => operations.diagnose(id));
  handle("remote:service-plan", (id, name, action) =>
    operations.maintenance.servicePlan(id, name, action),
  );
  handle("remote:logs", (id, source, name, lines) =>
    operations.maintenance.logs(id, source, name, lines),
  );
  handle("remote:health", (id) => operations.maintenance.health(id));
  handle("remote:health-history", async (id) => {
    await operations.profile(id);
    return (
      (await operations.load()).healthHistory?.filter(
        (h) => h.profileId === id,
      ) || []
    );
  });
  handle("remote:backup-list", (id) => operations.maintenance.list(id));
  handle("remote:backup-create", (id, kind, file, label) =>
    operations.maintenance.create(id, kind, file, label),
  );
  handle("remote:backup-preview", (id) => operations.maintenance.preview(id));
  handle("remote:backup-restore", (session, id, confirmed) =>
    operations.maintenance.restore(session, id, confirmed),
  );
  handle("remote:backup-remove", (id) => operations.maintenance.remove(id));
  handle("remote:backup-export", (id) => operations.maintenance.export(id));
  handle("remote:audit", (projectId) => operations.auditLog(projectId));
  handle("remote:probe", (id) => operations.probe(id));
  handle("remote:monitor-start", (id, interval) =>
    operations.startMonitor(id, interval),
  );
  handle("remote:monitor-stop", (id) => operations.stopMonitor(id));
  handle("remote:monitor-list", () => [...operations.monitors.keys()]);
  handle("remote:rdp", (id) => operations.rdp(id));
  handle("remote:desktop-start", (id, input) => embeddedRDP.start(id, input));
  handle("remote:desktop-bounds", (input) => embeddedRDP.bounds(input));
  handle("remote:desktop-stop", () => embeddedRDP.stop());
  handle("remote:key", () => operations.chooseKey());
  handle("remote:files", (id, dir) => operations.listFiles(id, dir));
  handle("remote:download", (id, file) => operations.download(id, file));
  handle("remote:upload", (id, dir, overwrite) =>
    operations.upload(id, dir, overwrite),
  );
  handle("settings:get", () => settingsStatus(settings));
  handle("settings:save", async (input) => {
    if (generation)
      throw new Error(
        "Espera a que termine o cancela la generación antes de cambiar de proveedor.",
      );
    const next = normalizeSettings(input, settings);
    if (isCLI(next.provider)) await resolveCLI(next.provider, next.cliPath);
    await persistSettings(next);
    settings = next;
    return settingsStatus(settings);
  });
  handle("settings:clear", async () => {
    generation?.abort();
    settings = null;
    await fs.rm(configPath(), { force: true });
  });
  handle("ai:test", async (input) => {
    if (generation)
      throw new Error(
        "Hay una consulta en curso. Cancélala antes de iniciar otra.",
      );
    const candidate = input
      ? normalizeSettings(input, settings)
      : requireSettings();
    const active = new AbortController();
    generation = active;
    try {
      return await testConnection(candidate, { signal: active.signal });
    } finally {
      if (generation === active) generation = null;
    }
  });
  handle("ai:cli-inspect", (provider, cliPath) => {
    if (!isCLI(provider)) throw new Error("Selecciona Codex CLI o Claude CLI.");
    const checked = normalizeSettings({ provider, cliPath });
    return inspectCLI(provider, checked.cliPath);
  });
  handle("ai:cli-choose", async () => {
    const result = await dialog.showOpenDialog(window, {
      title: "Elegir CLI oficial instalada",
      properties: ["openFile"],
      filters: [
        {
          name: "Ejecutable CLI",
          extensions: process.platform === "win32" ? ["exe", "cmd"] : ["*"],
        },
      ],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  handle("ai:generate", async (brief, repair, floorPlans) => {
    if (generation) throw new Error("Ya hay una generación en curso.");
    const active = new AbortController();
    generation = active;
    try {
      let images = checkedImages(floorPlans, brief?.floors);
      if (settings?.provider === "claude-cli") {
        // Claude's streamed stdin caps at 10 MB including base64 overhead.
        while (
          images.reduce((sum, image) => sum + image.data.length, 0) > 8_500_000
        ) {
          images = images.map((image) => {
            const raster = nativeImage.createFromBuffer(
              Buffer.from(image.data, "base64"),
            );
            const resized = raster.resize({
              width: Math.max(64, Math.floor(image.width * 0.8)),
              height: Math.max(64, Math.floor(image.height * 0.8)),
              quality: "best",
            });
            const size = resized.getSize();
            return {
              ...image,
              ...(image.transform?.calibration
                ? {
                    transform: {
                      ...image.transform,
                      calibration: {
                        ...image.transform.calibration,
                        pixelA: [
                          (image.transform.calibration.pixelA[0] * size.width) /
                            image.width,
                          (image.transform.calibration.pixelA[1] *
                            size.height) /
                            image.height,
                        ],
                        pixelB: [
                          (image.transform.calibration.pixelB[0] * size.width) /
                            image.width,
                          (image.transform.calibration.pixelB[1] *
                            size.height) /
                            image.height,
                        ],
                      },
                    },
                  }
                : {}),
              mimeType: "image/png",
              data: resized.toPNG().toString("base64"),
              width: size.width,
              height: size.height,
            };
          });
          if (images.every((image) => image.width <= 64 && image.height <= 64))
            break;
        }
      }
      return await generateDesign(requireSettings(), brief, {
        signal: active.signal,
        repair,
        floorPlans: images,
      });
    } finally {
      if (generation === active) generation = null;
    }
  });
  handle("ai:cancel", () => {
    generation?.abort();
  });
  handle("project:save", async (plan) => {
    validateProjectShape(plan);
    const name =
      plan.brief.name.replace(/[^\p{L}\p{N}._ -]/gu, "").slice(0, 60) ||
      "proyecto";
    const result = await dialog.showSaveDialog(window, {
      title: "Guardar proyecto ReTech.IA",
      defaultPath: `${name}.retech`,
      filters: [
        { name: "Proyecto con planos incluidos", extensions: ["retech"] },
        { name: "JSON sin imágenes", extensions: ["json"] },
      ],
    });
    if (result.canceled || !result.filePath) return false;
    await atomicWriteFile(
      result.filePath,
      JSON.stringify(
        /\.json$/i.test(result.filePath)
          ? plan
          : await packProject(plan, workspace),
      ),
    );
    return true;
  });
  handle("project:open", async () => {
    const result = await dialog.showOpenDialog(window, {
      title: "Abrir proyecto ReTech.IA",
      properties: ["openFile"],
      filters: [{ name: "Proyecto ReTech.IA", extensions: ["retech", "json"] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const info = await fs.stat(result.filePaths[0]);
    if (info.size > MAX_PACKAGE_BYTES)
      throw new Error("El archivo de proyecto supera 40 MB.");
    let plan;
    try {
      plan = JSON.parse(await fs.readFile(result.filePaths[0], "utf8"));
    } catch {
      throw new Error("No se pudo leer el JSON del proyecto.");
    }
    return unpackProject(plan, workspace, checkedImages);
  });
  handle("workspace:list", () => workspace.listProjects());
  handle("workspace:autosave", (plan) => workspace.autosaveProject(plan));
  handle("workspace:load", (id) => workspace.loadWorkspaceProject(id));
  handle("workspace:revisions", (id) => workspace.listRevisions(id));
  handle("workspace:restore", (id, revisionId) =>
    workspace.restoreRevision(id, revisionId),
  );
  handle("assets:store", (plans) =>
    workspace.storeFloorPlans(checkedImages(plans)),
  );
  handle("assets:load", (assetId) => workspace.loadFloorPlanAsset(assetId));
  handle("report:export", (html, suggestedName) =>
    exportReport(html, suggestedName),
  );
  handle("bundle:export", async (input) => {
    const files = validateBundle(input);
    const projectFile = files.find((f) => f.path === "proyecto.retech.json");
    const portable = projectFile
      ? await packProject(JSON.parse(projectFile.content), workspace)
      : null;
    const result = await dialog.showOpenDialog(window, {
      title: "Seleccionar carpeta para el paquete de instalación",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const suffix = new Date().toISOString().replace(/[:.]/g, "-");
    const output = path.join(result.filePaths[0], `ReTech-IA-${suffix}`);
    await fs.mkdir(output, { recursive: false });
    try {
      for (const file of files) {
        const target = path.resolve(output, file.path);
        if (!target.startsWith(`${output}${path.sep}`))
          throw new Error(
            "Ruta de exportación fuera de la carpeta seleccionada.",
          );
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, file.content, {
          encoding: "utf8",
          flag: "wx",
        });
      }
      if (portable)
        await fs.writeFile(
          path.join(output, "proyecto.retech"),
          JSON.stringify(portable),
          { flag: "wx", encoding: "utf8" },
        );
    } catch (error) {
      throw new Error(
        `No se pudo completar la exportación. Revisa el espacio disponible. ${error.code || ""}`,
      );
    }
    return output;
  });
}

function createWindow() {
  const icon = app.isPackaged
    ? path.join(process.resourcesPath, "app-icon.png")
    : path.join(__dirname, "../../assets/branding/retech-ia-app-icon-v2.png");
  window = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1080,
    minHeight: 720,
    title: "ReTech.IA — Network Studio",
    backgroundColor: "#f4f6fa",
    icon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, target) => {
    const allowed = devUrl
      ? new URL(target).origin === new URL(devUrl).origin
      : target.startsWith("retech://app/");
    if (!allowed) event.preventDefault();
  });
  window.once("ready-to-show", () => {
    if (!process.env.RETECH_HEADLESS) window.show();
  });
  window.on("closed", () => {
    void embeddedRDP?.stop();
    generation?.abort();
    operations?.close();
    window = null;
  });
  window.loadURL(devUrl || "retech://app/index.html");
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  const root = path.resolve(__dirname, "../dist");
  protocol.handle("retech", (request) => {
    const url = new URL(request.url);
    if (url.hostname !== "app")
      return new Response("Forbidden", { status: 403 });
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    const target = path.resolve(root, `.${pathname}`);
    if (target !== root && !target.startsWith(`${root}${path.sep}`))
      return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(target).href);
  });
  await loadSettings();
  workspace = new Workspace(app.getPath("userData"));
  operations = new Operations(app.getPath("userData"), {
    encrypt,
    decrypt,
    canEncrypt,
    dialog,
    window: () => window,
    emit: (event) => {
      if (window && !window.isDestroyed())
        window.webContents.send("remote:event", event);
    },
  });
  assistantStore = new AssistantStore(app.getPath("userData"), {
    encrypt,
    decrypt,
    canEncrypt,
  });
  operations.maintenance = new Maintenance(operations);
  embeddedRDP = new EmbeddedRDP(
    operations,
    screen,
    app.isPackaged
      ? path.join(process.resourcesPath, "rdp-host.ps1")
      : undefined,
  );
  discovery = new Discovery((event) => {
    if (window && !window.isDestroyed())
      window.webContents.send("network:event", event);
  });
  registerIPC();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
let finishingWorkspace = false;
app.on("before-quit", (event) => {
  discovery?.cancel();
  generation?.abort();
  if (finishingWorkspace) return;
  event.preventDefault();
  finishingWorkspace = true;
  // Finish filesystem writes already acknowledged by IPC before terminating.
  Promise.allSettled([
    ...(workspace?.queues.values() || []),
    operations?.close(),
    embeddedRDP?.stop(),
    assistantStore?.queue,
  ]).finally(() => app.quit());
});

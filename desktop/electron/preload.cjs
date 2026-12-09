"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("retech", {
  network: {
    scan: (input) => ipcRenderer.invoke("network:scan", input),
    snmp: (input) => ipcRenderer.invoke("network:snmp", input),
    cancel: () => ipcRenderer.invoke("network:cancel"),
    onProgress: (listener) => {
      const handler = (_event, value) => listener(value);
      ipcRenderer.on("network:event", handler);
      return () => ipcRenderer.removeListener("network:event", handler);
    },
  },
  assistant: {
    load: (projectId) => ipcRenderer.invoke("assistant:load", projectId),
    save: (projectId, messages) =>
      ipcRenderer.invoke("assistant:save", projectId, messages),
    ask: (input) => ipcRenderer.invoke("assistant:ask", input),
    status: (projectId) => ipcRenderer.invoke("assistant:status", projectId),
    cancel: (projectId) => ipcRenderer.invoke("assistant:cancel", projectId),
    observations: (projectId) =>
      ipcRenderer.invoke("assistant:observations", projectId),
  },
  remote: {
    list: (projectId) => ipcRenderer.invoke("remote:list", projectId),
    save: (input) => ipcRenderer.invoke("remote:save", input),
    remove: (id) => ipcRenderer.invoke("remote:remove", id),
    connect: (id) => ipcRenderer.invoke("remote:connect", id),
    trust: (id, fingerprint) =>
      ipcRenderer.invoke("remote:trust", id, fingerprint),
    sessions: () => ipcRenderer.invoke("remote:sessions"),
    history: (id) => ipcRenderer.invoke("remote:history", id),
    write: (id, data) => ipcRenderer.invoke("remote:write", id, data),
    resize: (id, cols, rows) =>
      ipcRenderer.invoke("remote:resize", id, cols, rows),
    disconnect: (id) => ipcRenderer.invoke("remote:disconnect", id),
    execute: (id, command, title) =>
      ipcRenderer.invoke("remote:execute", id, command, title),
    diagnose: (id) => ipcRenderer.invoke("remote:diagnose", id),
    servicePlan: (id, name, action) =>
      ipcRenderer.invoke("remote:service-plan", id, name, action),
    logs: (id, source, name, lines) =>
      ipcRenderer.invoke("remote:logs", id, source, name, lines),
    health: (id) => ipcRenderer.invoke("remote:health", id),
    healthHistory: (id) => ipcRenderer.invoke("remote:health-history", id),
    backups: (id) => ipcRenderer.invoke("remote:backup-list", id),
    createBackup: (id, kind, file, label) =>
      ipcRenderer.invoke("remote:backup-create", id, kind, file, label),
    previewBackup: (id) => ipcRenderer.invoke("remote:backup-preview", id),
    restoreBackup: (session, id, confirmed) =>
      ipcRenderer.invoke("remote:backup-restore", session, id, confirmed),
    removeBackup: (id) => ipcRenderer.invoke("remote:backup-remove", id),
    exportBackup: (id) => ipcRenderer.invoke("remote:backup-export", id),
    audit: (projectId) => ipcRenderer.invoke("remote:audit", projectId),
    probe: (id) => ipcRenderer.invoke("remote:probe", id),
    monitor: (id, interval) =>
      ipcRenderer.invoke("remote:monitor-start", id, interval),
    stopMonitor: (id) => ipcRenderer.invoke("remote:monitor-stop", id),
    monitors: () => ipcRenderer.invoke("remote:monitor-list"),
    rdp: (id) => ipcRenderer.invoke("remote:rdp", id),
    startDesktop: (id, input) =>
      ipcRenderer.invoke("remote:desktop-start", id, input),
    desktopBounds: (input) =>
      ipcRenderer.invoke("remote:desktop-bounds", input),
    stopDesktop: () => ipcRenderer.invoke("remote:desktop-stop"),
    chooseKey: () => ipcRenderer.invoke("remote:key"),
    files: (id, dir) => ipcRenderer.invoke("remote:files", id, dir),
    download: (id, file) => ipcRenderer.invoke("remote:download", id, file),
    upload: (id, dir, overwrite) =>
      ipcRenderer.invoke("remote:upload", id, dir, overwrite),
    onEvent: (listener) => {
      const handler = (_event, value) => listener(value);
      ipcRenderer.on("remote:event", handler);
      return () => ipcRenderer.removeListener("remote:event", handler);
    },
  },
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  clearSettings: () => ipcRenderer.invoke("settings:clear"),
  inspectCLI: (provider, cliPath) =>
    ipcRenderer.invoke("ai:cli-inspect", provider, cliPath),
  chooseCLI: () => ipcRenderer.invoke("ai:cli-choose"),
  testConnection: (settings) => ipcRenderer.invoke("ai:test", settings),
  generate: (brief, repair, floorPlans) =>
    ipcRenderer.invoke("ai:generate", brief, repair, floorPlans),
  cancelGeneration: () => ipcRenderer.invoke("ai:cancel"),
  saveProject: (plan) => ipcRenderer.invoke("project:save", plan),
  openProject: () => ipcRenderer.invoke("project:open"),
  exportBundle: (files) => ipcRenderer.invoke("bundle:export", files),
  listProjects: () => ipcRenderer.invoke("workspace:list"),
  autosaveProject: (plan) => ipcRenderer.invoke("workspace:autosave", plan),
  loadWorkspaceProject: (id) => ipcRenderer.invoke("workspace:load", id),
  listRevisions: (id) => ipcRenderer.invoke("workspace:revisions", id),
  restoreRevision: (id, revisionId) =>
    ipcRenderer.invoke("workspace:restore", id, revisionId),
  storeFloorPlans: (plans) => ipcRenderer.invoke("assets:store", plans),
  loadFloorPlanAsset: (assetId) => ipcRenderer.invoke("assets:load", assetId),
  exportReport: (html, suggestedName) =>
    ipcRenderer.invoke("report:export", html, suggestedName),
});

"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { validateProjectShape } = require("./files.cjs");
const { validateFloorPlans } = require("./providers.cjs");

const MAX_PROJECT_BYTES = 20_000_000;
const MAX_SNAPSHOT_BYTES = MAX_PROJECT_BYTES + 4096;
const MAX_ASSET_BYTES = 2_700_000;
const HASH = /^[a-f0-9]{64}$/;
const REVISION = /^\d{13}-[a-f0-9]{8}$/;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function projectKey(id) {
  if (
    typeof id !== "string" ||
    !id.trim() ||
    id.length > 100 ||
    /[\u0000-\u001f\u007f]/.test(id) ||
    !id.isWellFormed()
  )
    throw new Error("El identificador del proyecto no es válido.");
  return sha256(id);
}
function canonicalJSON(value) {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
function capturePlan(plan) {
  validateProjectShape(plan);
  const text = canonicalJSON(plan);
  if (Buffer.byteLength(text, "utf8") > MAX_PROJECT_BYTES)
    throw new Error("El proyecto supera el tamaño máximo de 20 MB.");
  return { plan: JSON.parse(text), contentHash: sha256(text) };
}

/** Caller selects and confines the target. Never removes the old destination on a failed rename. */
async function atomicWriteFile(target, contents) {
  const temporary = `${target}.tmp-${randomUUID()}`;
  let handle;
  try {
    handle = await fs.open(temporary, "wx", 0o600);
    await handle.writeFile(contents);
    await handle.sync();
    await handle.close();
    handle = null;
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(temporary, target);
        break;
      } catch (error) {
        if (!["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 7)
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
  } finally {
    await handle?.close().catch(() => {});
    await fs.unlink(temporary).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

class Workspace {
  constructor(
    userData,
    {
      now = () => Date.now(),
      revisionIntervalMs = 15000,
      maxRevisions = 30,
    } = {},
  ) {
    this.root = path.resolve(userData, "workspace");
    this.now = now;
    this.revisionIntervalMs = revisionIntervalMs;
    this.maxRevisions = Math.min(30, Math.max(1, maxRevisions));
    this.queues = new Map();
  }
  async directory(relative = "", create = true) {
    const target = path.resolve(this.root, relative);
    if (target !== this.root && !target.startsWith(`${this.root}${path.sep}`))
      throw new Error("Ruta fuera de la biblioteca local.");
    const parts = [this.root];
    if (relative) {
      let cursor = this.root;
      for (const part of path.relative(this.root, target).split(path.sep)) {
        cursor = path.join(cursor, part);
        parts.push(cursor);
      }
    }
    for (const directory of parts) {
      let info;
      try {
        info = await fs.lstat(directory);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        if (!create) return null;
        try {
          await fs.mkdir(directory, { recursive: directory === this.root });
        } catch (mkdirError) {
          if (mkdirError.code !== "EEXIST") throw mkdirError;
        }
        info = await fs.lstat(directory);
      }
      if (info.isSymbolicLink() || !info.isDirectory())
        throw new Error(
          "La biblioteca no admite enlaces ni carpetas redirigidas.",
        );
    }
    return target;
  }
  async readJSON(file, maxBytes) {
    const info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink())
      throw new Error("El archivo de biblioteca no es un archivo regular.");
    if (info.size > maxBytes)
      throw new Error("El archivo de biblioteca supera el tamaño permitido.");
    const contents = await fs.readFile(file);
    if (contents.length > maxBytes)
      throw new Error("El archivo de biblioteca supera el tamaño permitido.");
    return JSON.parse(contents.toString("utf8"));
  }
  async serialized(key, action) {
    const pending = (this.queues.get(key) || Promise.resolve())
      .catch(() => {})
      .then(action);
    this.queues.set(key, pending);
    try {
      return await pending;
    } finally {
      if (this.queues.get(key) === pending) this.queues.delete(key);
    }
  }
  validateSnapshot(value, expectedId) {
    if (
      !value ||
      value.format !== 1 ||
      typeof value.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(value.updatedAt))
    )
      throw new Error("El respaldo del proyecto no es válido.");
    const checked = capturePlan(value.plan);
    if (
      value.contentHash !== checked.contentHash ||
      (expectedId !== undefined && checked.plan.id !== expectedId)
    )
      throw new Error("La integridad del proyecto no es válida.");
    return { format: 1, updatedAt: value.updatedAt, ...checked };
  }
  async current(directory, expectedId, repair = true) {
    let invalid = false;
    for (const name of ["current.json", "current.backup.json"]) {
      try {
        const snapshot = this.validateSnapshot(
          await this.readJSON(path.join(directory, name), MAX_SNAPSHOT_BYTES),
          expectedId,
        );
        if (repair && name !== "current.json")
          await atomicWriteFile(
            path.join(directory, "current.json"),
            JSON.stringify(snapshot),
          );
        return snapshot;
      } catch (error) {
        if (error.code !== "ENOENT") invalid = true;
      }
    }
    if (!invalid) return null;
    throw new Error("No se pudo recuperar el proyecto ni su respaldo local.");
  }
  async revisionEntries(directory) {
    const revisions = await this.directory(
      path.relative(this.root, path.join(directory, "revisions")),
      false,
    );
    if (!revisions) return [];
    const entries = (await fs.readdir(revisions, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isFile() &&
          !entry.isSymbolicLink() &&
          REVISION.test(entry.name.replace(/\.json$/, "")) &&
          entry.name.endsWith(".json"),
      )
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(0, 500);
    const result = [];
    for (const entry of entries) {
      try {
        const snapshot = this.validateSnapshot(
          await this.readJSON(
            path.join(revisions, entry.name),
            MAX_SNAPSHOT_BYTES,
          ),
        );
        result.push({
          id: entry.name.slice(0, -5),
          createdAt: snapshot.updatedAt,
          name: snapshot.plan.brief.name,
          snapshot,
        });
      } catch {
        /* A damaged history entry does not hide other recoverable snapshots. */
      }
    }
    return result.sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
  }
  async saveCaptured(directory, captured, forceRevision = false) {
    const previous = await this.current(directory, captured.plan.id);
    if (!forceRevision && previous?.contentHash === captured.contentHash)
      return;
    const epoch = this.now();
    const updatedAt = new Date(epoch).toISOString();
    const snapshot = { format: 1, updatedAt, ...captured };
    if (previous)
      await atomicWriteFile(
        path.join(directory, "current.backup.json"),
        JSON.stringify(previous),
      );
    const entries = await this.revisionEntries(directory);
    if (
      forceRevision ||
      !entries.length ||
      epoch - Date.parse(entries[0].createdAt) >= this.revisionIntervalMs
    ) {
      const revisions = await this.directory(
        path.relative(this.root, path.join(directory, "revisions")),
      );
      const id = `${String(epoch).padStart(13, "0")}-${randomUUID().slice(0, 8)}`;
      await atomicWriteFile(
        path.join(revisions, `${id}.json`),
        JSON.stringify(snapshot),
      );
      const retained = [{ id, createdAt: updatedAt }, ...entries];
      for (const old of retained.slice(this.maxRevisions)) {
        const filename = path.join(revisions, `${old.id}.json`);
        const info = await fs.lstat(filename);
        if (info.isFile() && !info.isSymbolicLink()) await fs.unlink(filename);
      }
    }
    await atomicWriteFile(
      path.join(directory, "current.json"),
      JSON.stringify(snapshot),
    );
  }
  async autosaveProject(plan) {
    const captured = capturePlan(plan);
    const key = projectKey(captured.plan.id);
    await this.serialized(key, async () => {
      const directory = await this.directory(path.join("projects", key));
      await this.saveCaptured(directory, captured);
    });
  }
  async loadWorkspaceProject(id) {
    const key = projectKey(id);
    return this.serialized(key, async () => {
      const directory = await this.directory(path.join("projects", key), false);
      const snapshot = directory && (await this.current(directory, id));
      if (!snapshot)
        throw new Error(
          "El proyecto ya no está disponible en la biblioteca local.",
        );
      return snapshot.plan;
    });
  }
  async listProjects() {
    const projects = await this.directory("projects", false);
    if (!projects) return [];
    const entries = (await fs.readdir(projects, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isDirectory() &&
          !entry.isSymbolicLink() &&
          HASH.test(entry.name),
      )
      .slice(0, 500);
    const summaries = [];
    for (const entry of entries) {
      try {
        const directory = await this.directory(
          path.join("projects", entry.name),
          false,
        );
        const snapshot = directory && (await this.current(directory));
        if (!snapshot || projectKey(snapshot.plan.id) !== entry.name) continue;
        const plan = snapshot.plan;
        summaries.push({
          id: plan.id,
          name: plan.brief.name.slice(0, 200),
          updatedAt: snapshot.updatedAt,
          floors: Number.isInteger(plan.brief.floors) ? plan.brief.floors : 1,
          devices: plan.devices.length,
          source: plan.source,
        });
      } catch {
        /* Skip unavailable or corrupt entries; never follow external links. */
      }
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async listRevisions(id) {
    const key = projectKey(id);
    return this.serialized(key, async () => {
      const directory = await this.directory(path.join("projects", key), false);
      if (!directory) return [];
      const current = await this.current(directory, id);
      if (!current) return [];
      return (await this.revisionEntries(directory))
        .filter((entry) => entry.snapshot.plan.id === id)
        .slice(0, this.maxRevisions)
        .map(({ id, createdAt, name }) => ({ id, createdAt, name }));
    });
  }
  async restoreRevision(id, revisionId) {
    const key = projectKey(id);
    if (typeof revisionId !== "string" || !REVISION.test(revisionId))
      throw new Error("La revisión solicitada no es válida.");
    return this.serialized(key, async () => {
      const directory = await this.directory(path.join("projects", key), false);
      if (!directory)
        throw new Error(
          "El proyecto no está disponible en la biblioteca local.",
        );
      const revisions = await this.directory(
        path.join("projects", key, "revisions"),
        false,
      );
      if (!revisions) throw new Error("La revisión ya no está disponible.");
      const snapshot = this.validateSnapshot(
        await this.readJSON(
          path.join(revisions, `${revisionId}.json`),
          MAX_SNAPSHOT_BYTES,
        ),
        id,
      );
      await this.saveCaptured(directory, capturePlan(snapshot.plan), true);
      return snapshot.plan;
    });
  }
  async storeFloorPlans(input) {
    const images = validateFloorPlans(input, 6);
    const references = [];
    for (const image of images) {
      const assetId = sha256(Buffer.from(image.data, "base64"));
      await this.serialized(`asset-${assetId}`, async () => {
        const directory = await this.directory("assets");
        await atomicWriteFile(
          path.join(directory, `${assetId}.json`),
          JSON.stringify({
            format: 1,
            mimeType: image.mimeType,
            data: image.data,
            width: image.width,
            height: image.height,
          }),
        );
      });
      const { data, mimeType, ...reference } = image;
      references.push({ ...reference, assetId });
    }
    return references;
  }
  async loadFloorPlanAsset(assetId) {
    if (typeof assetId !== "string" || !HASH.test(assetId))
      throw new Error("La referencia al plano local no es válida.");
    const directory = await this.directory("assets", false);
    if (!directory) return null;
    try {
      const stored = await this.readJSON(
        path.join(directory, `${assetId}.json`),
        MAX_ASSET_BYTES,
      );
      if (!stored || stored.format !== 1) return null;
      const [image] = validateFloorPlans(
        [
          {
            id: "asset",
            name: "plano",
            reference: "",
            floor: 0,
            mimeType: stored.mimeType,
            data: stored.data,
            width: stored.width,
            height: stored.height,
          },
        ],
        1,
      );
      if (sha256(Buffer.from(image.data, "base64")) !== assetId) return null;
      return { data: image.data, mimeType: image.mimeType };
    } catch {
      return null;
    }
  }
}

module.exports = {
  Workspace,
  atomicWriteFile,
  projectKey,
  canonicalJSON,
  MAX_PROJECT_BYTES,
};

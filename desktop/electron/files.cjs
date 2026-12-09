"use strict";
const path = require("node:path");

function validateProjectShape(plan) {
  if (
    !plan ||
    typeof plan !== "object" ||
    plan.version !== 1 ||
    typeof plan.id !== "string" ||
    !plan.brief ||
    typeof plan.brief.name !== "string" ||
    !plan.design ||
    !Array.isArray(plan.design.rooms) ||
    !Array.isArray(plan.devices) ||
    !Array.isArray(plan.links) ||
    !Array.isArray(plan.subnets) ||
    !["ai", "local"].includes(plan.source)
  )
    throw new Error("El archivo no es un proyecto ReTech.IA compatible.");
  if (
    !plan.id.trim() ||
    plan.id.length > 100 ||
    /[\u0000-\u001f\u007f]/.test(plan.id) ||
    !plan.id.isWellFormed()
  )
    throw new Error("El identificador del proyecto no es válido.");
  if (Buffer.byteLength(JSON.stringify(plan), "utf8") > 20_000_000)
    throw new Error("El proyecto supera el tamaño máximo de 20 MB.");
  return plan;
}

function validateBundle(files) {
  if (!Array.isArray(files) || !files.length || files.length > 100)
    throw new Error("El paquete de exportación no es válido.");
  const seen = new Set();
  let size = 0;
  return files.map((file) => {
    if (
      !file ||
      typeof file.path !== "string" ||
      typeof file.content !== "string" ||
      file.path.length > 200 ||
      !/^[a-zA-Z0-9_./-]+$/.test(file.path)
    )
      throw new Error("Nombre de archivo de exportación no válido.");
    const pieces = file.path.split("/");
    if (
      path.isAbsolute(file.path) ||
      pieces.some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
      )
    )
      throw new Error("Ruta de exportación no permitida.");
    const key = file.path.toLowerCase();
    if (seen.has(key))
      throw new Error("Hay rutas duplicadas en la exportación.");
    seen.add(key);
    size += Buffer.byteLength(file.content, "utf8");
    // A bundle includes the project, survey CSV, vector report and predictions.
    // Its combined bound must accommodate a valid 20 MB project plus those views.
    if (size > 64_000_000)
      throw new Error("El paquete de exportación supera el límite de 64 MB.");
    return { path: pieces.join(path.sep), content: file.content };
  });
}

function prepareReportHTML(html) {
  if (
    typeof html !== "string" ||
    !html.trim() ||
    Buffer.byteLength(html, "utf8") > 5_000_000
  )
    throw new Error("El informe no es válido o supera el límite de 5 MB.");
  const policy =
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  return `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body>${html}</body></html>`;
}

module.exports = { validateProjectShape, validateBundle, prepareReportHTML };

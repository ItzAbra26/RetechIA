"use strict";
const { createHash } = require("node:crypto");
const { validateProjectShape } = require("./files.cjs");
const { validateFloorPlans } = require("./providers.cjs");
const FORMAT = "retech-project-package";
const MAX_PACKAGE_BYTES = 40_000_000;
async function packProject(plan, workspace) {
  validateProjectShape(plan);
  const assets = [];
  for (const ref of plan.floorPlanReferences || []) {
    if (!ref.assetId)
      throw new Error(
        `El plano ${ref.name} no tiene un activo local. Vuelve a importarlo antes de guardar el proyecto con planos.`,
      );
    if (assets.some((a) => a.assetId === ref.assetId)) continue;
    const asset = await workspace.loadFloorPlanAsset(ref.assetId);
    if (!asset)
      throw new Error(
        `Falta el plano local ${ref.name}. Vuelve a importarlo o guarda explícitamente un JSON sin imágenes.`,
      );
    assets.push({ assetId: ref.assetId, ...asset });
  }
  const result = { format: FORMAT, version: 1, project: plan, assets };
  if (Buffer.byteLength(JSON.stringify(result), "utf8") > MAX_PACKAGE_BYTES)
    throw new Error("El proyecto con planos supera 40 MB.");
  return result;
}
async function unpackProject(
  input,
  workspace,
  decodeImages = (images) => images,
) {
  if (input?.format !== FORMAT) return validateProjectShape(input);
  if (
    input.version !== 1 ||
    !Array.isArray(input.assets) ||
    input.assets.length > 6 ||
    Buffer.byteLength(JSON.stringify(input), "utf8") > MAX_PACKAGE_BYTES
  )
    throw new Error("Paquete de proyecto no válido.");
  const plan = validateProjectShape(input.project),
    refs = plan.floorPlanReferences || [],
    assets = new Map();
  for (const asset of input.assets) {
    if (
      !asset ||
      !/^[a-f0-9]{64}$/.test(asset.assetId) ||
      assets.has(asset.assetId) ||
      typeof asset.data !== "string" ||
      createHash("sha256")
        .update(Buffer.from(asset.data, "base64"))
        .digest("hex") !== asset.assetId
    )
      throw new Error(
        "Un plano del paquete no supera la comprobación de integridad.",
      );
    assets.set(asset.assetId, asset);
  }
  if (
    refs.length > 6 ||
    assets.size !== new Set(refs.map((r) => r.assetId)).size
  )
    throw new Error("Los planos del paquete no coinciden con sus referencias.");
  const images = refs.map((ref) => {
    const asset = assets.get(ref.assetId);
    if (!asset) throw new Error("Falta un plano incluido en el proyecto.");
    return { ...ref, mimeType: asset.mimeType, data: asset.data };
  });
  if (images.length) {
    const checked = decodeImages(validateFloorPlans(images, plan.brief.floors));
    const restored = await workspace.storeFloorPlans(checked);
    for (const ref of refs)
      if (restored.find((r) => r.id === ref.id)?.assetId !== ref.assetId)
        throw new Error("No coincide el hash del plano restaurado.");
  }
  return plan;
}
module.exports = { packProject, unpackProject, MAX_PACKAGE_BYTES };

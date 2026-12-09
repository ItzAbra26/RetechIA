import { createServer } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const server = await createServer({ server: { middlewareMode: true } });
try {
  const { sampleBrief } = await server.ssrLoadModule("/src/domain/sample.ts");
  const { createPlan, createLocalDesign } = await server.ssrLoadModule(
    "/src/domain/planner.ts",
  );
  const { buildExportFiles } = await server.ssrLoadModule(
    "/src/domain/export.ts",
  );
  const plan = createPlan(sampleBrief, createLocalDesign(sampleBrief), "local");
  const root = path.resolve("examples/campus-norte");
  const files = buildExportFiles(plan);
  for (const file of files) {
    const target = path.resolve(root, file.path);
    if (!target.startsWith(root + path.sep))
      throw new Error("Ruta de ejemplo no válida.");
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content, "utf8");
  }
  console.log(`Ejemplo local generado: ${files.length} archivos en ${root}`);
} finally {
  await server.close();
}

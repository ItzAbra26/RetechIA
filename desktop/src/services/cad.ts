import type { DrawingEntity, ImportedDrawing } from "../domain/types";
export interface CADResult {
  format: "DXF" | "IFC";
  name: string;
  sourceUnits: string;
  scaleToMetres: number | null;
  entities: DrawingEntity[];
  omitted: Record<string, number>;
  notes: string[];
}
export function readCAD(
  file: File,
  onProgress: (message: string) => void,
  signal: AbortSignal,
): Promise<CADResult> {
  if (file.size > 30_000_000)
    return Promise.reject(
      new Error(
        "El archivo CAD/BIM supera los 30 MB. Exporta una planta o un modelo reducido.",
      ),
    );
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./cad.worker.ts", import.meta.url), {
      type: "module",
    });
    const finish = (error?: Error, value?: CADResult) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      error ? reject(error) : resolve(value!);
    };
    const cancel = () => finish(new Error("Importación cancelada."));
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "El archivo excede el tiempo de importación de 90 segundos. Reduce el modelo.",
          ),
        ),
      90_000,
    );
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.progress) onProgress(data.progress);
      else if (data.error) finish(new Error(data.error));
      else finish(undefined, data.result);
    };
    worker.onerror = () =>
      finish(new Error("No se pudo interpretar el archivo CAD/BIM."));
    file.arrayBuffer().then(
      (buffer) => {
        if (!signal.aborted)
          worker.postMessage({ name: file.name, buffer }, [buffer]);
        else cancel();
      },
      (e) => finish(e),
    );
  });
}
export function alignDrawing(
  result: CADResult,
  floor: number,
  scale: number,
  x: number,
  z: number,
  rotation: number,
): ImportedDrawing {
  if (
    !Number.isFinite(scale) ||
    scale <= 0 ||
    scale > 10000 ||
    ![x, z, rotation].every(Number.isFinite)
  )
    throw new Error("Revisa las unidades y la alineación del dibujo.");
  const all = result.entities.flatMap((e) => e.points),
    origin: [number, number] = [
      Math.min(...all.map((p) => p[0])),
      Math.min(...all.map((p) => p[1])),
    ];
  const a = (rotation * Math.PI) / 180;
  const transform = ([px, pz]: [number, number]): [number, number] => {
    const dx = (px - origin[0]) * scale,
      dz = (pz - origin[1]) * scale;
    return [
      x + dx * Math.cos(a) - dz * Math.sin(a),
      z + dx * Math.sin(a) + dz * Math.cos(a),
    ];
  };
  return {
    id: crypto.randomUUID(),
    format: result.format,
    name: result.name,
    floor,
    sourceUnits: result.sourceUnits,
    scaleToMetres: scale,
    sourceOrigin: origin,
    importedAt: new Date().toISOString(),
    omitted: result.omitted,
    entities: result.entities.map((e) => ({
      ...e,
      points: e.points.map(transform),
      holes: e.holes?.map((r) => r.map(transform)),
      elevation: e.elevation * scale,
      height: e.height === undefined ? undefined : e.height * scale,
    })),
  };
}

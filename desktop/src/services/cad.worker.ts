import { DxfParser } from "dxf-parser";
import clipping from "polygon-clipping";
import type { MultiPolygon, Polygon } from "polygon-clipping";
import type { DrawingEntity, PointXZ } from "../domain/types";
import type { CADResult } from "./cad";
import wasmURL from "web-ifc/web-ifc.wasm?url";

const MAX_ENTITIES = 5000,
  MAX_POINTS = 60000;
function progress(message: string) {
  postMessage({ progress: message });
}
const safeName = (value: unknown, fallback: string) =>
  String(value || fallback).slice(0, 200);
function checkResult(result: CADResult) {
  let points = 0;
  result.entities = result.entities.filter((e) => {
    points +=
      e.points.length + (e.holes || []).reduce((n, r) => n + r.length, 0);
    if (points > MAX_POINTS || result.entities.length > MAX_ENTITIES)
      throw new Error(
        "El dibujo supera 5000 entidades o 60000 vértices. Exporta una planta reducida.",
      );
    return (
      e.points.length >= 2 &&
      e.points.every((p) => p.every(Number.isFinite)) &&
      Number.isFinite(e.elevation)
    );
  });
  if (!result.entities.length)
    throw new Error(
      "No hay geometría compatible en este archivo. Revisa los formatos admitidos.",
    );
  return result;
}
function dxf(name: string, buffer: ArrayBuffer): CADResult {
  const text = new TextDecoder().decode(buffer);
  if (text.startsWith("AutoCAD Binary DXF"))
    throw new Error(
      "Convierte el DXF binario a DXF ASCII antes de importarlo.",
    );
  progress("Leyendo capas y geometría DXF…");
  const parsed = new DxfParser().parseSync(text);
  if (!parsed) throw new Error("El DXF no contiene datos legibles.");
  const units: Record<number, [string, number]> = {
    1: ["pulgadas", 0.0254],
    2: ["pies", 0.3048],
    4: ["milímetros", 0.001],
    5: ["centímetros", 0.01],
    6: ["metros", 1],
    7: ["kilómetros", 1000],
    10: ["yardas", 0.9144],
    14: ["decímetros", 0.1],
  };
  const unit = units[Number(parsed.header?.$INSUNITS)];
  const result: CADResult = {
    format: "DXF",
    name,
    sourceUnits: unit?.[0] || "Sin unidad declarada",
    scaleToMetres: unit?.[1] ?? null,
    entities: [],
    omitted: {},
    notes: [
      "DXF ASCII: LINE, POLYLINE/LWPOLYLINE, ARC, CIRCLE e INSERT 2D. Arcos discretizados; textos, cotas, splines y sólidos se enumeran como omitidos.",
    ],
  };
  const omit = (key: string) =>
    (result.omitted[key] = (result.omitted[key] || 0) + 1);
  type Matrix = [number, number, number, number, number, number];
  const identity: Matrix = [1, 0, 0, 1, 0, 0],
    apply = (p: PointXZ, m: Matrix): PointXZ => [
      p[0] * m[0] + p[1] * m[2] + m[4],
      p[0] * m[1] + p[1] * m[3] + m[5],
    ];
  const multiply = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  let visited = 0;
  function parse(
    entity: any,
    m: Matrix,
    depth = 0,
    parentLayer = "0",
    baseElevation = 0,
    prefix = "",
  ) {
    if (++visited > 20000)
      throw new Error("El DXF contiene demasiadas entidades o inserciones.");
    const layer =
      entity.layer === "0" ? parentLayer : entity.layer || parentLayer;
    if (entity.inPaperSpace) {
      omit("Espacio papel");
      return;
    }
    if (
      (entity.extrusionDirectionZ !== undefined &&
        entity.extrusionDirectionZ !== 1) ||
      entity.extrusionDirectionX ||
      entity.extrusionDirectionY
    ) {
      omit("Plano OCS no horizontal");
      return;
    }
    if (entity.type === "INSERT") {
      const block = parsed!.blocks?.[entity.name];
      if (!block || depth >= 10) {
        omit("INSERT no resuelto");
        return;
      }
      const a = ((entity.rotation || 0) * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a),
        sx = entity.xScale ?? 1,
        sy = entity.yScale ?? 1;
      const bx = block.position?.x || 0,
        by = block.position?.y || 0;
      const local: Matrix = [
        sx * c,
        sx * s,
        -sy * s,
        sy * c,
        (entity.position?.x || 0) - bx * sx * c + by * sy * s,
        (entity.position?.y || 0) - bx * sx * s - by * sy * c,
      ];
      if (entity.columnCount > 1 || entity.rowCount > 1) {
        omit("MINSERT matriz");
        return;
      }
      for (const child of block.entities)
        parse(
          child,
          multiply(m, local),
          depth + 1,
          layer,
          baseElevation + (entity.position?.z || 0),
          `${prefix}${entity.handle || visited}:`,
        );
      return;
    }
    let points: PointXZ[] = [],
      closed = false,
      elevation =
        Number(
          entity.elevation ?? entity.center?.z ?? entity.vertices?.[0]?.z ?? 0,
        ) + baseElevation;
    if (["LINE", "POLYLINE", "LWPOLYLINE"].includes(entity.type)) {
      const vertices = entity.vertices || [];
      closed = !!entity.shape;
      if (
        vertices.some(
          (v: any) => Math.abs((v.z ?? 0) - (vertices[0]?.z ?? 0)) > 0.0001,
        )
      ) {
        omit("Polilínea no horizontal");
        return;
      }
      for (let i = 0; i < vertices.length; i++) {
        const v = vertices[i],
          next = vertices[(i + 1) % vertices.length],
          a: PointXZ = [v.x, v.y];
        points.push(a);
        if (v.bulge && (closed || i < vertices.length - 1)) {
          const b: PointXZ = [next.x, next.y],
            bulge = v.bulge,
            chord = Math.hypot(b[0] - a[0], b[1] - a[1]),
            theta = 4 * Math.atan(bulge);
          const cx =
              (a[0] + b[0]) / 2 -
              ((b[1] - a[1]) * (1 - bulge * bulge)) / (4 * bulge),
            cy =
              (a[1] + b[1]) / 2 +
              ((b[0] - a[0]) * (1 - bulge * bulge)) / (4 * bulge);
          const start = Math.atan2(a[1] - cy, a[0] - cx),
            radius = Math.hypot(a[0] - cx, a[1] - cy),
            steps = Math.max(2, Math.ceil(Math.abs(theta) / (Math.PI / 36)));
          if (!chord) continue;
          for (let j = 1; j < steps; j++)
            points.push([
              cx + radius * Math.cos(start + (theta * j) / steps),
              cy + radius * Math.sin(start + (theta * j) / steps),
            ]);
        }
      }
    } else if (entity.type === "ARC" || entity.type === "CIRCLE") {
      const start = entity.type === "CIRCLE" ? 0 : entity.startAngle;
      let span =
        entity.type === "CIRCLE" ? Math.PI * 2 : entity.endAngle - start;
      if (span <= 0) span += Math.PI * 2;
      const count = Math.max(8, Math.ceil(span / (Math.PI / 36)));
      closed = entity.type === "CIRCLE";
      for (let i = 0; i <= (closed ? count - 1 : count); i++)
        points.push([
          entity.center.x +
            entity.radius * Math.cos(start + (span * i) / count),
          entity.center.y +
            entity.radius * Math.sin(start + (span * i) / count),
        ]);
    } else {
      omit(entity.type);
      return;
    }
    if (points.length > 2048) {
      omit("Entidad de más de 2048 vértices");
      return;
    }
    if (
      closed &&
      points.length > 2 &&
      Math.hypot(
        points[0][0] - points.at(-1)![0],
        points[0][1] - points.at(-1)![1],
      ) < 1e-8
    )
      points.pop();
    result.entities.push({
      id: `${prefix}${entity.handle || visited}`.slice(0, 120),
      label: safeName(entity.type, "Geometría"),
      layer: safeName(layer, "0"),
      kind: "line",
      points: points.map((p) => apply(p, m)),
      closed,
      elevation,
    });
  }
  for (const entity of parsed.entities) parse(entity, identity);
  // dxf-parser discards unknown entity classes. Count those source records explicitly.
  const parsedTypes = new Set(
    [
      ...parsed.entities,
      ...Object.values(parsed.blocks || {}).flatMap((b) => b.entities),
    ].map((e) => e.type),
  );
  const records = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let section = "",
    nextSection = false;
  for (let i = 0; i + 1 < records.length; i += 2) {
    const code = Number(records[i].trim()),
      value = records[i + 1].trim();
    if (code === 0 && value === "SECTION") {
      nextSection = true;
      continue;
    }
    if (nextSection && code === 2) {
      section = value;
      nextSection = false;
      continue;
    }
    if (code === 0 && value === "ENDSEC") {
      section = "";
      continue;
    }
    if (
      code === 0 &&
      ["ENTITIES", "BLOCKS"].includes(section) &&
      /^[A-Z0-9_]{1,60}$/.test(value) &&
      !["BLOCK", "ENDBLK", "SEQEND", "VERTEX"].includes(value) &&
      !parsedTypes.has(value)
    )
      omit(`DXF sin lector: ${value}`);
  }
  return checkResult(result);
}

async function ifc(name: string, buffer: ArrayBuffer): Promise<CADResult> {
  progress("Cargando el lector BIM local…");
  const IFC = await import("web-ifc"),
    api = new IFC.IfcAPI();
  await api.Init(() => wasmURL, true);
  let model = -1;
  const result: CADResult = {
    format: "IFC",
    name,
    sourceUnits: "Metros (conversión de unidades IFC)",
    scaleToMetres: 1,
    entities: [],
    omitted: {},
    notes: [
      "IFC STEP: huellas de IfcSpace, IfcWall/WallStandardCase, IfcSlab, IfcDoor e IfcWindow. Conserva identificadores, nombre, clase, elevación y altura. La proyección horizontal se calcula sobre la malla, no importa un modelo BIM editable completo.",
    ],
  };
  try {
    model = api.OpenModel(new Uint8Array(buffer), {
      COORDINATE_TO_ORIGIN: false,
      MEMORY_LIMIT: 512 * 1024 * 1024,
      CIRCLE_SEGMENTS: 24,
    });
    if (model < 0)
      throw new Error(
        "No se pudo abrir el IFC. Usa IFC2x3 o IFC4 STEP sin comprimir.",
      );
    const types: [number, DrawingEntity["kind"], string][] = [
      [IFC.IFCSPACE, "space", "IfcSpace"],
      [IFC.IFCWALL, "wall", "IfcWall"],
      [IFC.IFCWALLSTANDARDCASE, "wall", "IfcWallStandardCase"],
      [IFC.IFCSLAB, "slab", "IfcSlab"],
      [IFC.IFCDOOR, "door", "IfcDoor"],
      [IFC.IFCWINDOW, "window", "IfcWindow"],
    ];
    const seen = new Set<number>();
    let trianglesRead = 0;
    for (const [type, kind, layer] of types) {
      const ids = api.GetLineIDsWithType(model, type);
      for (let i = 0; i < ids.size(); i++) {
        const id = ids.get(i);
        if (seen.has(id)) continue;
        seen.add(id);
        if (seen.size > 2000)
          throw new Error(
            "El IFC supera los 2000 elementos arquitectónicos admitidos. Exporta una planta.",
          );
        progress(`Proyectando ${layer} · ${i + 1}/${ids.size()}…`);
        let flat: ReturnType<typeof api.GetFlatMesh> | undefined;
        try {
          flat = api.GetFlatMesh(model, id, true);
          let projected: MultiPolygon = [];
          let minY = Infinity,
            maxY = -Infinity;
          for (let g = 0; g < flat.geometries.size(); g++) {
            const placed = flat.geometries.get(g),
              geometry = api.GetGeometry(model, placed.geometryExpressID);
            try {
              const v = api.GetVertexArray(
                  geometry.GetVertexData(),
                  geometry.GetVertexDataSize(),
                ),
                indices = api.GetIndexArray(
                  geometry.GetIndexData(),
                  geometry.GetIndexDataSize(),
                ),
                m = placed.flatTransformation;
              if (indices.length / 3 > 20000)
                throw new Error("Malla demasiado compleja");
              const point = (idx: number) => {
                const a = idx * 6,
                  x = v[a],
                  y = v[a + 1],
                  z = v[a + 2];
                return [
                  m[0] * x + m[4] * y + m[8] * z + m[12],
                  m[1] * x + m[5] * y + m[9] * z + m[13],
                  m[2] * x + m[6] * y + m[10] * z + m[14],
                ];
              };
              let batch: Polygon[] = [];
              const merge = () => {
                if (batch.length) {
                  projected = clipping.union(projected, ...batch);
                  batch = [];
                }
              };
              for (let j = 0; j < indices.length; j += 3) {
                if (++trianglesRead > 250000)
                  throw new Error(
                    "El IFC supera los 250000 triángulos admitidos.",
                  );
                const a = point(indices[j]),
                  b = point(indices[j + 1]),
                  c = point(indices[j + 2]);
                minY = Math.min(minY, a[1], b[1], c[1]);
                maxY = Math.max(maxY, a[1], b[1], c[1]);
                // web-ifc exposes Y-up geometry. Project X,Z and reverse Z to preserve conventional plan orientation.
                const ring: PointXZ[] = [
                  [a[0], -a[2]],
                  [b[0], -b[2]],
                  [c[0], -c[2]],
                ];
                const area =
                  (ring[1][0] - ring[0][0]) * (ring[2][1] - ring[0][1]) -
                  (ring[1][1] - ring[0][1]) * (ring[2][0] - ring[0][0]);
                if (Math.abs(area) > 1e-8) batch.push([ring]);
                if (batch.length >= 64) merge();
              }
              merge();
            } finally {
              geometry.delete?.();
            }
          }
          const line = api.GetLine(model, id, false);
          if (!projected.length) {
            result.omitted[`${layer} sin huella`] =
              (result.omitted[`${layer} sin huella`] || 0) + 1;
            continue;
          }
          for (const [part, polygon] of projected.entries()) {
            const rings = polygon.map((r) =>
              r.slice(0, -1).map(([x, z]) => [x, z] as PointXZ),
            );
            if (rings.some((r) => r.length > 2048) || rings.length > 9)
              throw new Error("Huella demasiado compleja");
            result.entities.push({
              id: `IFC-${id}-${part}`,
              label: safeName(line.Name?.value, `${layer} #${id}`),
              layer,
              kind,
              points: rings[0],
              holes: rings.slice(1),
              closed: true,
              elevation: minY,
              height: maxY - minY,
            });
          }
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (message.includes("250000")) throw e;
          result.omitted[`${layer} no convertido`] =
            (result.omitted[`${layer} no convertido`] || 0) + 1;
        } finally {
          flat?.delete?.();
        }
      }
    }
    const elements = api.GetLineIDsWithType(model, IFC.IFCELEMENT, true);
    let others = 0;
    for (let i = 0; i < elements.size(); i++)
      if (!seen.has(elements.get(i))) others++;
    if (others) result.omitted["Otros elementos BIM"] = others;
    return checkResult(result);
  } finally {
    if (model >= 0) api.CloseModel(model);
    api.Dispose();
  }
}

self.onmessage = async ({
  data,
}: {
  data: { name: string; buffer: ArrayBuffer };
}) => {
  try {
    const extension = data.name.split(".").at(-1)?.toLowerCase();
    if (extension !== "dxf" && extension !== "ifc")
      throw new Error(
        "Usa DXF ASCII o IFC STEP. DWG, RVT e IFCZIP requieren exportación previa.",
      );
    postMessage({
      result:
        extension === "dxf"
          ? dxf(data.name, data.buffer)
          : await ifc(data.name, data.buffer),
    });
  } catch (e) {
    postMessage({
      error: e instanceof Error ? e.message : "No se pudo importar el dibujo.",
    });
  }
};

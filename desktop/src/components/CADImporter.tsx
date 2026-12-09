import { useEffect, useRef, useState } from "react";
import type {
  BuildingDesign,
  DrawingEntity,
  Plan,
  PointXZ,
  WallDefinition,
} from "../domain/types";
import { alignDrawing, readCAD } from "../services/cad";
import type { CADResult } from "../services/cad";
import {
  boundaryBounds,
  boundaryPath,
  validateBoundary,
} from "../domain/geometry";
import { floorBoundary, floorHeight } from "../domain/architecture";

export default function CADImporter({
  plan,
  floor,
  onApply,
}: {
  plan: Plan;
  floor: number;
  onApply: (design: BuildingDesign, label: string) => boolean;
}) {
  const input = useRef<HTMLInputElement>(null),
    controller = useRef<AbortController | null>(null);
  const [result, setResult] = useState<CADResult | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [scale, setScale] = useState(""),
    [x, setX] = useState(0),
    [z, setZ] = useState(0),
    [rotation, setRotation] = useState(0),
    [layer, setLayer] = useState(""),
    [low, setLow] = useState(-10000),
    [high, setHigh] = useState(10000);
  const [drawingId, setDrawingId] = useState(""),
    [entityId, setEntityId] = useState(""),
    [roomId, setRoomId] = useState("");
  useEffect(() => () => controller.current?.abort(), []);
  const drawings = plan.design.drawings?.filter((d) => d.floor === floor) || [],
    drawing = drawings.find((d) => d.id === drawingId) ?? drawings[0];
  const entities =
      drawing?.entities.filter(
        (e) =>
          (!layer || e.layer === layer) &&
          e.elevation >= low &&
          e.elevation <= high,
      ) || [],
    entity = entities.find((e) => e.id === entityId) ?? entities[0];
  const layers = [
    ...new Set(
      (result?.entities || drawing?.entities || []).map((e) => e.layer),
    ),
  ];
  async function load(file: File) {
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const value = await readCAD(file, setMessage, active.signal);
      if (active.signal.aborted) return;
      setResult(value);
      setScale(value.scaleToMetres === null ? "" : String(value.scaleToMetres));
      setLayer("");
      setLow(-10000);
      setHigh(10000);
      setMessage(
        "Lectura terminada. Revisa unidades y selección antes de guardar.",
      );
    } catch (e) {
      if (!active.signal.aborted)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (controller.current === active) setBusy(false);
    }
  }
  function apply(action: () => void) {
    try {
      setError("");
      action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function save() {
    if (!result || !scale)
      throw new Error(
        "Selecciona explícitamente una unidad o introduce los metros por unidad.",
      );
    const filtered = {
      ...result,
      entities: result.entities.filter(
        (e) =>
          (!layer || e.layer === layer) &&
          e.elevation >= low &&
          e.elevation <= high,
      ),
    };
    if (!filtered.entities.length)
      throw new Error("La selección no contiene entidades.");
    if (result.entities.length > filtered.entities.length)
      filtered.omitted = {
        ...result.omitted,
        "Filtradas por capa/elevación":
          result.entities.length - filtered.entities.length,
      };
    const item = alignDrawing(filtered, floor, Number(scale), x, z, rotation);
    if (
      onApply(
        { ...plan.design, drawings: [...(plan.design.drawings || []), item] },
        `Importar ${item.format}: ${item.name}`,
      )
    ) {
      setDrawingId(item.id);
      setResult(null);
      setMessage(
        "Dibujo guardado. Selecciona contornos o tramos para convertirlos en arquitectura.",
      );
    }
  }
  function boundary(e: DrawingEntity) {
    if (!e.closed || e.points.length < 3)
      throw new Error("Selecciona un contorno cerrado.");
    const b = { outer: e.points, holes: e.holes };
    validateBoundary(b);
    return b;
  }
  function asWall(e: DrawingEntity) {
    let start: PointXZ,
      end: PointXZ,
      thickness = 0.12;
    if (e.closed) {
      // The longest footprint edge defines the direction; project all vertices onto its axes.
      let a = e.points[0],
        b = e.points[1],
        length = 0;
      for (let i = 0; i < e.points.length; i++) {
        const p = e.points[i],
          q = e.points[(i + 1) % e.points.length],
          d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d > length) {
          a = p;
          b = q;
          length = d;
        }
      }
      if (length < 0.05) throw new Error("Huella de muro demasiado pequeña.");
      const ux = (b[0] - a[0]) / length,
        uz = (b[1] - a[1]) / length,
        along = e.points.map((p) => p[0] * ux + p[1] * uz),
        cross = e.points.map((p) => -p[0] * uz + p[1] * ux),
        c = (Math.min(...cross) + Math.max(...cross)) / 2;
      const p = Math.min(...along),
        q = Math.max(...along);
      thickness = Math.max(
        0.03,
        Math.min(2, Math.max(...cross) - Math.min(...cross)),
      );
      start = [ux * p - uz * c, uz * p + ux * c];
      end = [ux * q - uz * c, uz * q + ux * c];
    } else {
      if (e.points.length !== 2)
        throw new Error(
          "Para un muro de polilínea abierta, importa cada tramo desde una capa LINE o selecciona un tramo simple.",
        );
      [start, end] = e.points;
    }
    const wall: WallDefinition = {
      id: crypto.randomUUID(),
      floor,
      start,
      end,
      enabled: true,
      material: "drywall",
      thickness,
      height: Math.max(
        0.1,
        Math.min(
          e.height || floorHeight(plan, floor) - 0.25,
          floorHeight(plan, floor),
        ),
      ),
      openings: [],
    };
    onApply(
      { ...plan.design, walls: [...(plan.design.walls || []), wall] },
      "Convertir entidad CAD/BIM en muro",
    );
  }
  return (
    <details className="architecture-panel">
      <summary>Importar CAD / BIM</summary>
      <p>
        DXF ASCII e IFC2x3/IFC4 STEP · hasta 30 MB. La lectura se hace en este
        ordenador. DWG, RVT e IFCZIP requieren exportación previa.
      </p>
      <input
        ref={input}
        hidden
        type="file"
        accept=".dxf,.ifc"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void load(file);
          e.target.value = "";
        }}
      />
      <button
        className="editor-button"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        Abrir archivo DXF o IFC
      </button>
      {busy && (
        <button
          className="editor-button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setMessage("Importación cancelada.");
          }}
        >
          Cancelar importación
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>
            {result.name} · {result.entities.length} entidades ·{" "}
            {result.sourceUnits}
          </p>
          {result.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <label>
            Metros por unidad de origen
            <input
              type="number"
              step="any"
              min=".000001"
              value={scale}
              onChange={(e) => setScale(e.target.value)}
            />
          </label>
          <div className="editor-button-row">
            <button className="editor-button" onClick={() => setScale(".001")}>
              Milímetros
            </button>
            <button className="editor-button" onClick={() => setScale("1")}>
              Metros
            </button>
          </div>
          <div className="editor-field-grid">
            {(
              [
                ["X (m)", x, setX],
                ["Z (m)", z, setZ],
                ["Giro (°)", rotation, setRotation],
              ] as const
            ).map(([label, value, setter]) => (
              <label key={label}>
                {label}
                <input
                  type="number"
                  step=".01"
                  value={value}
                  onChange={(e) => setter(Number(e.target.value))}
                />
              </label>
            ))}
          </div>
        </>
      )}
      {(result || drawing) && (
        <>
          <label>
            Capa / clase
            <select value={layer} onChange={(e) => setLayer(e.target.value)}>
              <option value="">Todas</option>
              {layers.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <p>
            Filtra la elevación de origen para separar niveles. Se expresa en
            las unidades de origen del dibujo.
          </p>
          <div className="editor-field-grid">
            <label>
              Elevación mínima
              <input
                type="number"
                step="any"
                value={low}
                onChange={(e) => setLow(Number(e.target.value))}
              />
            </label>
            <label>
              Elevación máxima
              <input
                type="number"
                step="any"
                value={high}
                onChange={(e) => setHigh(Number(e.target.value))}
              />
            </label>
          </div>
          <p>
            Entidades omitidas:{" "}
            {Object.entries((result || drawing)!.omitted)
              .map(([type, n]) => `${type}: ${n}`)
              .join(" · ") || "ninguna"}
          </p>
        </>
      )}
      {result && (
        <button className="editor-button primary" onClick={() => apply(save)}>
          Guardar selección en esta planta
        </button>
      )}
      {drawing && (
        <>
          <label>
            Dibujo guardado
            <select
              value={drawing.id}
              onChange={(e) => {
                setDrawingId(e.target.value);
                setLayer("");
                setEntityId("");
              }}
            >
              {drawings.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Entidad
            <select
              value={entity?.id || ""}
              onChange={(e) => setEntityId(e.target.value)}
            >
              {entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label} · {e.id} · cota {e.elevation.toFixed(2)} m
                </option>
              ))}
            </select>
          </label>
          {entity && (
            <>
              <p>
                {entity.layer} · {entity.points.length} vértices ·{" "}
                {entity.closed ? "cerrada" : "abierta"}
                {entity.height !== undefined
                  ? ` · altura ${entity.height.toFixed(2)} m`
                  : ""}
              </p>
              <button
                className="editor-button"
                onClick={() =>
                  apply(() => {
                    const b = boundary(entity);
                    onApply(
                      {
                        ...plan.design,
                        floors: [
                          ...(plan.design.floors || []).filter(
                            (f) => f.floor !== floor,
                          ),
                          {
                            floor,
                            height: floorHeight(plan, floor),
                            boundary: b,
                          },
                        ],
                      },
                      "Usar contorno CAD/BIM como planta",
                    );
                  })
                }
              >
                Usar como contorno de planta
              </button>
              <label>
                Sala de destino
                <select
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                >
                  <option value="">Crear sala auxiliar nueva</option>
                  {plan.design.rooms
                    .filter((r) => r.floor === floor)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="editor-button"
                onClick={() =>
                  apply(() => {
                    const b = boundary(entity),
                      bounds = boundaryBounds(b),
                      existing = plan.design.rooms.find((r) => r.id === roomId);
                    const room = existing
                      ? { ...existing, ...bounds, boundary: b }
                      : {
                          id: crypto.randomUUID(),
                          name: entity.label.slice(0, 100),
                          type: "utility" as const,
                          floor,
                          ...bounds,
                          boundary: b,
                        };
                    onApply(
                      {
                        ...plan.design,
                        rooms: [
                          ...plan.design.rooms.filter((r) => r.id !== room.id),
                          room,
                        ],
                      },
                      "Convertir contorno CAD/BIM en sala",
                    );
                  })
                }
              >
                Convertir contorno en sala
              </button>
              <p>
                La conversión a muro aproxima una huella cerrada mediante su eje
                y espesor. El dibujo original se conserva.
              </p>
              <button
                className="editor-button"
                onClick={() => apply(() => asWall(entity))}
              >
                Convertir en muro editable
              </button>
            </>
          )}
          <button
            className="editor-button danger"
            onClick={() => {
              if (
                confirm(
                  "¿Eliminar este dibujo CAD/BIM de la planta? Los muros y salas convertidos se conservan.",
                )
              )
                onApply(
                  {
                    ...plan.design,
                    drawings: plan.design.drawings?.filter(
                      (d) => d.id !== drawing.id,
                    ),
                  },
                  "Eliminar referencia CAD/BIM",
                );
            }}
          >
            Eliminar dibujo guardado
          </button>
        </>
      )}
    </details>
  );
}

export function CADOverlay({ plan, floor }: { plan: Plan; floor: number }) {
  return (
    <g pointerEvents="none" opacity=".55">
      {plan.design.drawings
        ?.filter((d) => d.floor === floor)
        .flatMap((d) =>
          d.entities.map((e) =>
            e.closed ? (
              <path
                key={`${d.id}:${e.id}`}
                d={boundaryPath({ outer: e.points, holes: e.holes })}
                fill={e.kind === "space" ? "#dce9fa" : "none"}
                fillRule="evenodd"
                stroke="#7894ba"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ) : (
              <polyline
                key={`${d.id}:${e.id}`}
                points={e.points.map((p) => p.join(",")).join(" ")}
                fill="none"
                stroke="#7894ba"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ),
          ),
        )}
    </g>
  );
}

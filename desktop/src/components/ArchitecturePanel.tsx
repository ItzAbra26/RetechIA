import { useEffect, useMemo, useState } from "react";
import type {
  BuildingDesign,
  Plan,
  WallDefinition,
  WallMaterial,
  WallOpening,
} from "../domain/types";
import {
  floorBoundary,
  floorHeight,
  resolveWalls,
  WALL_MATERIALS,
} from "../domain/architecture";
import { boundarySchema } from "../domain/schema";
import "./architecture.css";

export default function ArchitecturePanel({
  plan,
  floor,
  selectedWall,
  onSelectWall,
  points,
  onApply,
}: {
  plan: Plan;
  floor: number;
  selectedWall: string;
  onSelectWall: (id: string) => void;
  points: { x: number; z: number }[];
  onApply: (design: BuildingDesign, label: string) => boolean;
}) {
  const walls = useMemo(
    () => resolveWalls(plan).filter((w) => w.floor === floor),
    [plan, floor],
  );
  const wall = walls.find((w) => w.id === selectedWall) ?? walls[0];
  const [height, setHeight] = useState(3.6),
    [outline, setOutline] = useState(""),
    [holes, setHoles] = useState("[]"),
    [error, setError] = useState("");
  const [draft, setDraft] = useState<WallDefinition | null>(null);
  useEffect(() => {
    const b = floorBoundary(plan, floor);
    setHeight(floorHeight(plan, floor));
    setOutline(b.outer.map((p) => p.join(", ")).join("\n"));
    setHoles(JSON.stringify(b.holes || []));
    setError("");
  }, [plan.design.floors, plan.brief, floor]);
  useEffect(
    () =>
      setDraft(
        wall
          ? { ...wall, openings: wall.openings.map((o) => ({ ...o })) }
          : null,
      ),
    [wall],
  );
  function applyFloor(rectangular = false) {
    try {
      const boundary = rectangular
        ? undefined
        : boundarySchema.parse({
            outer: outline
              .trim()
              .split(/\r?\n/)
              .filter(Boolean)
              .map((l) =>
                l
                  .trim()
                  .split(/[,;\s]+/)
                  .map(Number),
              ),
            holes: JSON.parse(holes),
          });
      const floors = [
        ...(plan.design.floors || []).filter((f) => f.floor !== floor),
        { floor, height, boundary },
      ];
      if (
        onApply(
          { ...plan.design, floors },
          "Editar contorno y altura de planta",
        )
      )
        setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function saveWall(value: WallDefinition) {
    return onApply(
      {
        ...plan.design,
        walls: [
          ...(plan.design.walls || []).filter(
            (w) =>
              w.id !== value.id && (!value.edgeId || w.edgeId !== value.edgeId),
          ),
          value,
        ],
      },
      "Editar muro y aberturas",
    );
  }
  function opening(index: number, change: Partial<WallOpening>) {
    if (draft)
      setDraft({
        ...draft,
        openings: draft.openings.map((o, i) =>
          i === index ? { ...o, ...change } : o,
        ),
      });
  }
  return (
    <details className="architecture-panel">
      <summary>Arquitectura · planta {floor + 1}</summary>
      <p>
        Unidades en metros. Las alturas y los materiales afectan al 3D, las
        rutas y la estimación de radio.
      </p>
      <label>
        Altura entre plantas
        <input
          type="number"
          min="2.4"
          max="12"
          step=".1"
          value={height}
          onChange={(e) => setHeight(Number(e.target.value))}
        />
      </label>
      <label>
        Contorno de planta · X, Z por línea
        <textarea
          rows={5}
          value={outline}
          maxLength={24000}
          onChange={(e) => setOutline(e.target.value)}
        />
      </label>
      <label>
        Patios y huecos interiores · JSON
        <textarea
          rows={2}
          value={holes}
          maxLength={48000}
          onChange={(e) => setHoles(e.target.value)}
        />
      </label>
      <button className="editor-button" onClick={() => applyFloor()}>
        Guardar planta
      </button>
      <button className="editor-button" onClick={() => applyFloor(true)}>
        Contorno rectangular
      </button>
      {error && <p role="alert">{error}</p>}
      <label>
        Muro
        <select
          value={wall?.id || ""}
          onChange={(e) => onSelectWall(e.target.value)}
        >
          {walls.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label} · {w.length.toFixed(2)} m
            </option>
          ))}
        </select>
      </label>
      {draft && wall && (
        <>
          <label className="editor-check">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) =>
                setDraft({ ...draft, enabled: e.target.checked })
              }
            />
            Muro activo
          </label>
          <label>
            Material
            <select
              value={draft.material}
              onChange={(e) =>
                setDraft({ ...draft, material: e.target.value as WallMaterial })
              }
            >
              {Object.entries(WALL_MATERIALS).map(([id, m]) => (
                <option key={id} value={id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <div className="editor-field-grid">
            {(["thickness", "height"] as const).map((key) => (
              <label key={key}>
                {key === "height" ? "Altura" : "Espesor"} (m)
                <input
                  type="number"
                  step=".01"
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
          </div>
          <p>
            Longitud {wall.length.toFixed(2)} m. Los extremos de muros de sala
            siguen sus vértices.
          </p>
          {!draft.edgeId && (
            <div className="editor-field-grid">
              {(["start", "end"] as const).flatMap((key) =>
                [0, 1].map((axis) => (
                  <label key={`${key}${axis}`}>
                    {key === "start" ? "Inicio" : "Fin"} {axis ? "Z" : "X"}
                    <input
                      type="number"
                      step=".01"
                      value={draft[key]?.[axis] ?? 0}
                      onChange={(e) => {
                        const p: [number, number] = [...(draft[key] || [0, 0])];
                        p[axis] = Number(e.target.value);
                        setDraft({ ...draft, [key]: p });
                      }}
                    />
                  </label>
                )),
              )}
            </div>
          )}
          {draft.openings.map((o, i) => (
            <fieldset key={o.id}>
              <legend>
                {o.type === "door" ? "Puerta" : "Ventana"} {i + 1}
              </legend>
              {(["offset", "width", "bottom", "height"] as const).map((key) => (
                <label key={key}>
                  {
                    {
                      offset: "Desde el inicio",
                      width: "Ancho",
                      bottom: "Cota inferior",
                      height: "Altura",
                    }[key]
                  }{" "}
                  (m)
                  <input
                    type="number"
                    step=".01"
                    value={o[key]}
                    onChange={(e) =>
                      opening(i, { [key]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <label className="editor-check">
                <input
                  type="checkbox"
                  checked={o.open}
                  onChange={(e) => opening(i, { open: e.target.checked })}
                />
                Abierta
              </label>
              <button
                className="editor-button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    openings: draft.openings.filter((_, index) => index !== i),
                  })
                }
              >
                Quitar abertura
              </button>
            </fieldset>
          ))}
          <div className="editor-button-row">
            {(["door", "window"] as const).map((type) => (
              <button
                key={type}
                className="editor-button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    openings: [
                      ...draft.openings,
                      {
                        id: crypto.randomUUID(),
                        type,
                        offset: 0.3,
                        width: type === "door" ? 0.9 : 1.2,
                        bottom: type === "door" ? 0 : 0.9,
                        height: type === "door" ? 2.1 : 1.1,
                        open: false,
                      },
                    ],
                  })
                }
              >
                Añadir {type === "door" ? "puerta" : "ventana"}
              </button>
            ))}
          </div>
          <button
            className="editor-button primary"
            onClick={() => saveWall(draft)}
          >
            Guardar muro y aberturas
          </button>
          <button
            className="editor-button"
            onClick={() =>
              onApply(
                {
                  ...plan.design,
                  walls: plan.design.walls?.filter((w) => w.id !== draft.id),
                },
                draft.edgeId
                  ? "Restablecer muro"
                  : "Eliminar muro independiente",
              )
            }
          >
            {draft.edgeId ? "Restablecer muro" : "Eliminar muro"}
          </button>
        </>
      )}
      <p>Para un tabique independiente, marca dos puntos con Medir.</p>
      <button
        className="editor-button"
        disabled={points.length !== 2}
        onClick={() => {
          const id = crypto.randomUUID();
          if (
            saveWall({
              id,
              floor,
              start: [points[0].x, points[0].z],
              end: [points[1].x, points[1].z],
              height: height - 0.25,
              thickness: 0.12,
              material: "drywall",
              enabled: true,
              openings: [],
            })
          )
            onSelectWall(id);
        }}
      >
        Crear muro entre los puntos
      </button>
    </details>
  );
}

import { useEffect, useState } from "react";
import type {
  Brief,
  FloorPlanReference,
  ReferenceTransform,
} from "../domain/types";
import { calibrateReference, referenceTransform } from "../domain/reference";

export default function ReferenceAlignment({
  reference,
  brief,
  points,
  onApply,
}: {
  reference: FloorPlanReference;
  brief: Brief;
  points: { x: number; z: number }[];
  onApply: (value: ReferenceTransform | undefined) => boolean;
}) {
  const [draft, setDraft] = useState(() =>
    referenceTransform(reference, brief),
  );
  const [distance, setDistance] = useState(1),
    [error, setError] = useState("");
  useEffect(() => {
    setDraft(referenceTransform(reference, brief));
    setError("");
  }, [reference, brief]);
  return (
    <div className="reference-alignment">
      <p>
        Posición y dimensiones en metros. El giro se aplica alrededor de la
        esquina superior izquierda.
      </p>
      <div className="editor-field-grid">
        {(
          [
            ["x", "X"],
            ["z", "Z"],
            ["width", "Ancho"],
            ["depth", "Fondo"],
            ["rotation", "Giro (°)"],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              step="0.01"
              value={draft[key]}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  [key]: Number(e.target.value),
                  calibration: undefined,
                })
              }
            />
          </label>
        ))}
      </div>
      <button className="editor-button" onClick={() => onApply(draft)}>
        Aplicar alineación
      </button>
      <p>
        Con la herramienta Medir, marca dos puntos del plano cuya distancia
        conozcas.
      </p>
      <label>
        Distancia real (m)
        <input
          type="number"
          min="0.01"
          step="0.01"
          value={distance}
          onChange={(e) => setDistance(Number(e.target.value))}
        />
      </label>
      <button
        className="editor-button"
        disabled={points.length !== 2}
        onClick={() => {
          try {
            setError("");
            onApply(
              calibrateReference(
                reference,
                brief,
                [points[0].x, points[0].z],
                [points[1].x, points[1].z],
                distance,
              ),
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Calibrar con los dos puntos
      </button>
      {reference.transform?.calibration && (
        <p>
          Calibración guardada: {reference.transform.calibration.distanceM} m
          entre los puntos de referencia.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="editor-button" onClick={() => onApply(undefined)}>
        Restablecer ajuste proporcional
      </button>
    </div>
  );
}

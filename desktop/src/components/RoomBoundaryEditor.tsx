import { useEffect, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import type { PolygonBoundary, Room } from "../domain/types";
import { boundaryArea, roomBoundary } from "../domain/geometry";
import { boundarySchema } from "../domain/schema";
import "./room-boundary.css";

export default function RoomBoundaryEditor({
  room,
  onApply,
}: {
  room: Room;
  onApply: (boundary: PolygonBoundary | undefined) => boolean;
}) {
  const [outer, setOuter] = useState(""),
    [holes, setHoles] = useState("[]"),
    [error, setError] = useState("");
  useEffect(() => {
    const boundary = roomBoundary(room);
    setOuter(boundary.outer.map((point) => point.join(", ")).join("\n"));
    setHoles(JSON.stringify(boundary.holes || [], null, 2));
    setError("");
  }, [room]);
  function apply() {
    try {
      const points = outer
        .trim()
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) =>
          line
            .trim()
            .split(/[,;\s]+/)
            .map(Number),
        );
      const boundary = boundarySchema.parse({
        outer: points,
        holes: JSON.parse(holes || "[]"),
      });
      if (onApply(boundary)) setError("");
    } catch {
      setError(
        "Revisa los vértices: una pareja X, Z por línea, punto decimal y al menos tres puntos. Los huecos se expresan como listas JSON de parejas.",
      );
    }
  }
  return (
    <details className="editor-boundary-form">
      <summary>Contorno poligonal y huecos</summary>
      <p className="editor-note">
        {boundaryArea(roomBoundary(room)).toFixed(2)} m² útiles. Coordenadas
        absolutas en metros; el contorno debe ser simple y los huecos deben
        quedar dentro. Los equipos se conservan y no pueden quedar fuera de la
        forma nueva.
      </p>
      <label>
        Vértices X, Z
        <textarea
          aria-label="Vértices del contorno de la sala"
          rows={6}
          value={outer}
          maxLength={24000}
          onChange={(event) => setOuter(event.target.value)}
          spellCheck={false}
        />
      </label>
      <label>
        Huecos interiores (JSON)
        <textarea
          aria-label="Huecos del contorno de la sala"
          rows={3}
          value={holes}
          maxLength={48000}
          onChange={(event) => setHoles(event.target.value)}
          spellCheck={false}
        />
      </label>
      <button type="button" className="editor-button primary" onClick={apply}>
        <Check size={14} />
        Aplicar contorno
      </button>
      {room.boundary && (
        <button
          type="button"
          className="editor-button"
          onClick={() => onApply(undefined)}
        >
          <RotateCcw size={14} />
          Volver al rectángulo
        </button>
      )}
      {error && (
        <p role="alert" className="editor-note">
          {error}
        </p>
      )}
    </details>
  );
}

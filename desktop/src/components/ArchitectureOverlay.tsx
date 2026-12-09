import type { Plan } from "../domain/types";
import { boundaryPath } from "../domain/geometry";
import {
  floorBoundary,
  resolveWalls,
  WALL_MATERIALS,
  wallPoint,
} from "../domain/architecture";
export default function ArchitectureOverlay({
  plan,
  floor,
  ppm,
  selected,
  onSelect,
  interactive,
}: {
  plan: Plan;
  floor: number;
  ppm: number;
  selected: string;
  onSelect: (id: string) => void;
  interactive: boolean;
}) {
  return (
    <g>
      <path
        d={boundaryPath(floorBoundary(plan, floor))}
        fill="none"
        fillRule="evenodd"
        stroke="#9bacc3"
        strokeWidth={2 / ppm}
        pointerEvents="none"
      />
      {resolveWalls(plan)
        .filter((w) => w.floor === floor && w.enabled)
        .map((w) => (
          <g
            key={w.id}
            pointerEvents={interactive ? "auto" : "none"}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(w.id);
            }}
            role="button"
            aria-label={`${w.label}, ${w.length.toFixed(2)} metros`}
          >
            <title>
              {w.label} · {w.length.toFixed(2)} m ·{" "}
              {WALL_MATERIALS[w.material].label}
            </title>
            <line
              x1={w.start[0]}
              y1={w.start[1]}
              x2={w.end[0]}
              y2={w.end[1]}
              stroke={
                selected === w.id ? "#4263eb" : WALL_MATERIALS[w.material].color
              }
              strokeWidth={Math.max(w.thickness, 3 / ppm)}
            />
            {w.openings.map((o) => {
              const a = wallPoint(w, o.offset),
                b = wallPoint(w, o.offset + o.width);
              return (
                <line
                  key={o.id}
                  x1={a[0]}
                  y1={a[1]}
                  x2={b[0]}
                  y2={b[1]}
                  stroke={o.type === "door" ? "#f8faff" : "#5d9ec9"}
                  strokeWidth={Math.max(w.thickness + 0.035, 4 / ppm)}
                  strokeDasharray={o.type === "door" ? "0.08 0.06" : undefined}
                >
                  <title>
                    {o.type === "door" ? "Puerta" : "Ventana"} · {o.width} ×{" "}
                    {o.height} m · {o.open ? "abierta" : "cerrada"}
                  </title>
                </line>
              );
            })}
          </g>
        ))}
    </g>
  );
}

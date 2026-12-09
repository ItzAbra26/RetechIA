import { useEffect, useRef, useState } from "react";
import type { APRadioProfile, Plan } from "../domain/types";
import { radioFor } from "../domain/radios";
import { rfSettingsFor } from "../domain/rf";
import { validatePlan } from "../domain/schema";
import { applyProjectEdits } from "../domain/edits";
import type { RadioProposal } from "../domain/radioOptimizer";
import "./catalogue.css";
export default function RadioProfiles({
  plan,
  floor,
  onChange,
  onError,
}: {
  plan: Plan;
  floor: number;
  onChange: (plan: Plan, label?: string) => void;
  onError: (message: string) => void;
}) {
  const settings = rfSettingsFor(plan),
    aps = plan.devices.filter((d) => d.type === "ap" && d.floor === floor),
    [apId, setApId] = useState(aps[0]?.id || ""),
    [draft, setDraft] = useState<APRadioProfile | null>(null),
    [channels, setChannels] = useState(""),
    [proposal, setProposal] = useState<RadioProposal | null>(null),
    [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const id = aps.some((a) => a.id === apId) ? apId : aps[0]?.id || "";
    if (id !== apId) setApId(id);
    setDraft(id ? radioFor(plan, id, settings) : null);
    setProposal(null);
  }, [plan, apId, floor]);
  useEffect(
    () =>
      setChannels(
        settings.band === "2.4"
          ? "1, 6, 11"
          : settings.band === "5"
            ? "36, 40, 44, 48"
            : "5, 21, 37, 53",
      ),
    [settings.band],
  );
  useEffect(
    () => () => {
      worker.current?.terminate();
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const fields: {
    key: Exclude<
      keyof APRadioProfile,
      "apId" | "band" | "enabled" | "widthMHz"
    >;
    label: string;
    step: number;
  }[] = [
    { key: "channel", label: "Canal primario", step: 1 },
    { key: "powerDbm", label: "Potencia conducida (dBm)", step: 1 },
    { key: "gainDbi", label: "Ganancia de antena (dBi)", step: 0.1 },
    { key: "heightM", label: "Altura (m)", step: 0.1 },
    { key: "azimuthDeg", label: "Azimut (° desde +X)", step: 1 },
    { key: "beamwidthDeg", label: "Apertura horizontal (°)", step: 1 },
    { key: "activeClients", label: "Clientes simultáneos", step: 1 },
    { key: "mbpsPerClient", label: "Demanda por cliente (Mb/s)", step: 1 },
    { key: "noiseFloorDbm", label: "Ruido a 20 MHz (dBm)", step: 1 },
  ];
  function apply(next: Plan, label: string) {
    try {
      onChange(validatePlan(next), label);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  }
  function finish() {
    worker.current?.terminate();
    worker.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setBusy(false);
  }
  function optimize() {
    finish();
    setBusy(true);
    setProposal(null);
    const w = new Worker(
      new URL("../services/radioOptimizer.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.current = w;
    w.onmessage = ({ data }) => {
      finish();
      if (data.error) onError(data.error);
      else setProposal(data.result);
    };
    w.onerror = () => {
      finish();
      onError("No se pudo preparar la propuesta de radio.");
    };
    timer.current = setTimeout(() => {
      finish();
      onError(
        "La propuesta superó 45 segundos. Reduce el número de AP o la complejidad de muros.",
      );
    }, 45000);
    w.postMessage({
      plan,
      floor,
      channels: channels
        .split(/[,;\s]+/)
        .filter(Boolean)
        .map(Number),
    });
  }
  return (
    <section className="catalogue-panel">
      <h3>Radios, antenas y capacidad</h3>
      <p>
        Perfiles de la banda {settings.band} GHz. Se estima interferencia
        simultánea y solapamiento de canal; la capacidad usa un modelo
        simplificado con 45 % de eficiencia. No representa una medición ni una
        velocidad garantizada.
      </p>
      <div className="catalogue-grid">
        <label>
          AP de esta planta
          <select value={apId} onChange={(e) => setApId(e.target.value)}>
            {aps.map((ap) => (
              <option key={ap.id} value={ap.id}>
                {ap.label}
              </option>
            ))}
          </select>
        </label>
        {draft && (
          <>
            <label>
              Ancho (MHz)
              <select
                value={draft.widthMHz}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    widthMHz: Number(
                      e.target.value,
                    ) as APRadioProfile["widthMHz"],
                  })
                }
              >
                {[20, 40, 80, 160, 320].map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            {fields.map(({ key, label, step }) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  step={step}
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
            <label>
              <span>Radio activa</span>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, enabled: e.target.checked })
                }
              />
            </label>
            <button
              className="button primary"
              onClick={() =>
                apply(
                  {
                    ...plan,
                    radios: [
                      ...(plan.radios || []).filter(
                        (r) => r.apId !== draft.apId || r.band !== draft.band,
                      ),
                      draft,
                    ],
                  },
                  "Guardar perfil de radio",
                )
              }
            >
              Guardar perfil de radio
            </button>
            <button
              className="button secondary"
              onClick={() =>
                apply(
                  {
                    ...plan,
                    radios: plan.radios?.filter(
                      (r) => r.apId !== apId || r.band !== settings.band,
                    ),
                  },
                  "Restablecer radio",
                )
              }
            >
              Restablecer radio
            </button>
          </>
        )}
      </div>
      <p>
        Elige canales según país, entorno, DFS y capacidades del AP. El espectro
        se aproxima mediante un intervalo centrado en la frecuencia primaria.
      </p>
      <label>
        Canales disponibles para la propuesta
        <input
          value={channels}
          maxLength={200}
          onChange={(e) => setChannels(e.target.value)}
        />
      </label>
      <button
        className="button secondary"
        disabled={busy || !aps.length}
        onClick={optimize}
      >
        {busy ? "Preparando propuesta…" : "Proponer ubicación y canales de AP"}
      </button>
      {busy && (
        <button className="button secondary" onClick={finish}>
          Cancelar propuesta
        </button>
      )}
      {proposal && (
        <div className="catalogue-spec">
          <b>
            RSSI objetivo: {proposal.beforePercent.toFixed(1)} % →{" "}
            {proposal.afterPercent.toFixed(1)} % de {proposal.samples} muestras
          </b>
          <p>{proposal.note}</p>
          <ul>
            {proposal.placements.map((p) => (
              <li key={p.deviceId}>
                {p.deviceId}: X {p.x.toFixed(2)}, Z {p.z.toFixed(2)} m · canal{" "}
                {proposal.radios.find((r) => r.apId === p.deviceId)?.channel}
              </li>
            ))}
          </ul>
          <button
            className="button primary"
            onClick={() => {
              try {
                const next = applyProjectEdits(
                  {
                    ...plan,
                    radios: [
                      ...(plan.radios || []).filter(
                        (r) =>
                          !proposal.radios.some(
                            (p) => p.apId === r.apId && p.band === r.band,
                          ),
                      ),
                      ...proposal.radios,
                    ],
                  },
                  {
                    devicePlacements: [
                      ...(plan.edits?.devicePlacements || []).filter(
                        (p) =>
                          !proposal.placements.some(
                            (q) => q.deviceId === p.deviceId,
                          ),
                      ),
                      ...proposal.placements,
                    ],
                    cableRoutes: plan.edits?.cableRoutes || [],
                  },
                );
                apply(next, "Aplicar propuesta de AP y canales");
                setProposal(null);
              } catch (e) {
                onError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Aplicar propuesta al diseño
          </button>
        </div>
      )}
    </section>
  );
}

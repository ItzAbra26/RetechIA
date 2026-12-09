import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  Info,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import type { EngineeringProfile, Plan } from "../domain/types";
import { auditPlan, profileFor } from "../domain/engineering";
import { validateEngineeringProfile } from "../domain/schema";

export default function EngineeringPanel({
  plan,
  onChange,
  onLocate,
}: {
  plan: Plan;
  onChange: (plan: Plan, label?: string) => void;
  onLocate: (deviceId?: string, linkId?: string, floor?: number) => void;
}) {
  const findings = auditPlan(plan),
    profile = profileFor(plan);
  const [filter, setFilter] = useState("all"),
    [error, setError] = useState("");
  const visible = findings.filter(
    (f) => filter === "all" || f.severity === filter,
  );
  const fields: {
    key: keyof EngineeringProfile;
    label: string;
    unit: string;
  }[] = [
    {
      key: "accessCopperPorts",
      label: "Puertos de cobre por switch de acceso",
      unit: "puertos",
    },
    {
      key: "accessFiberPorts",
      label: "Uplinks ópticos por switch de acceso",
      unit: "puertos",
    },
    {
      key: "coreCopperPorts",
      label: "Puertos de cobre por core",
      unit: "puertos",
    },
    {
      key: "coreFiberPorts",
      label: "Puertos ópticos por core",
      unit: "puertos",
    },
    {
      key: "accessPoeBudgetWatts",
      label: "Presupuesto PoE por switch de acceso",
      unit: "W",
    },
    { key: "apWatts", label: "Potencia requerida por AP", unit: "W" },
    { key: "rackUnits", label: "Capacidad útil por rack", unit: "U" },
    { key: "serverRackUnits", label: "Ocupación por servidor", unit: "U" },
  ];
  function update(key: keyof EngineeringProfile, value: number) {
    try {
      const next = validateEngineeringProfile({ ...profile, [key]: value });
      onChange({ ...plan, engineering: next }, "Cambiar perfil técnico");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <section className="content-page engineering-page">
      <div className="content-heading">
        <div>
          <span className="section-caption">REVISIÓN DEL DISEÑO</span>
          <h2>Encuentra los límites antes de instalar.</h2>
          <p>
            Comprobaciones calculadas sobre la topología, las rutas y el perfil
            de hardware.
          </p>
        </div>
        <span className="tag">
          <ShieldCheck size={16} />
          Revisión técnica
        </span>
      </div>
      <div className="review-summary">
        {(
          [
            { id: "error", label: "Errores de diseño", icon: AlertTriangle },
            { id: "warning", label: "Avisos por revisar", icon: AlertTriangle },
            { id: "info", label: "Supuestos y alcance", icon: Info },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            className={`review-counter ${item.id} ${filter === item.id ? "selected" : ""}`}
            onClick={() => setFilter(filter === item.id ? "all" : item.id)}
          >
            <item.icon size={20} />
            <b>{findings.filter((f) => f.severity === item.id).length}</b>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      <div className="engineering-layout">
        <div>
          <div className="engineering-filter">
            <h3>Hallazgos y acciones</h3>
            <select
              aria-label="Filtrar hallazgos"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">Todos los hallazgos</option>
              <option value="error">Errores</option>
              <option value="warning">Avisos</option>
              <option value="info">Supuestos</option>
            </select>
          </div>
          <div className="findings-list">
            {visible.map((f) => (
              <article className={`finding ${f.severity}`} key={f.id}>
                <div className="finding-icon">
                  {f.severity === "info" ? (
                    <Info size={18} />
                  ) : (
                    <AlertTriangle size={18} />
                  )}
                </div>
                <div>
                  <span className="finding-severity">
                    {f.severity === "error"
                      ? "ERROR"
                      : f.severity === "warning"
                        ? "AVISO"
                        : "ALCANCE"}
                    {f.floor !== undefined ? ` · PLANTA ${f.floor + 1}` : ""}
                  </span>
                  <h3>{f.title}</h3>
                  <p>{f.detail}</p>
                  <div className="finding-action">
                    <b>Acción recomendada</b>
                    <p>{f.recommendation}</p>
                  </div>
                  {(f.deviceId || f.linkId || f.floor !== undefined) && (
                    <button
                      className="text-button"
                      onClick={() => onLocate(f.deviceId, f.linkId, f.floor)}
                    >
                      Localizar en el plano
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!visible.length && (
              <div className="empty-state">
                <CircleCheck size={28} />
                <h3>Sin hallazgos de este tipo</h3>
                <p>
                  Esto solo cubre las comprobaciones implementadas, no certifica
                  la instalación.
                </p>
              </div>
            )}
          </div>
        </div>
        <aside className="technical-profile">
          <div>
            <Settings2 size={18} />
            <h3>Perfil de hardware</h3>
          </div>
          <p>
            Introduce las especificaciones de los modelos que vas a utilizar.
            Los valores iniciales son hipótesis, no una selección de fabricante.
          </p>
          {fields.map((f) => (
            <label key={f.key} className="profile-field">
              <span>{f.label}</span>
              <div>
                <input
                  aria-label={f.label}
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={profile[f.key]}
                  onChange={(e) => update(f.key, Number(e.target.value))}
                />
                <small>{f.unit}</small>
              </div>
            </label>
          ))}
          {error && (
            <p className="feedback error" role="alert">
              {error}
            </p>
          )}
          <div className="notice">
            <Info size={17} />
            <p>
              La capacidad del perfil se comprueba frente al diseño actual;
              cambiarla no añade switches ni modifica conexiones
              automáticamente.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

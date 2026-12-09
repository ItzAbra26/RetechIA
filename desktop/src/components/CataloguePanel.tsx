import { useState } from "react";
import type { Plan } from "../domain/types";
import {
  emptyHardware,
  HARDWARE_CATALOGUE,
  modelFor,
  modelsFor,
  OPTICAL_CATALOGUE,
} from "../domain/catalogue";
import { hardwareSelectionSchema, validatePlan } from "../domain/schema";
import { budgetFor } from "../domain/engineering";
import "./catalogue.css";
export default function CataloguePanel({
  plan,
  onChange,
  onError,
}: {
  plan: Plan;
  onChange: (plan: Plan, label?: string) => void;
  onError: (message: string) => void;
}) {
  const [deviceId, setDeviceId] = useState(
      plan.devices.find((d) => d.type === "switch")?.id || plan.devices[0].id,
    ),
    [modelId, setModelId] = useState<string | null>(null),
    [price, setPrice] = useState(""),
    [custom, setCustom] = useState(
      JSON.stringify(
        {
          ...HARDWARE_CATALOGUE[0],
          id: "mi-modelo",
          manufacturer: "Fabricante",
          model: "Modelo",
          source: "",
          notes: "Datos introducidos por el usuario.",
        },
        null,
        2,
      ),
    );
  const selection = plan.hardware || emptyHardware(),
    device = plan.devices.find((d) => d.id === deviceId),
    models = modelsFor(plan).filter(
      (m) => device && m.types.includes(device.type),
    ),
    assigned = device && modelFor(plan, device.id),
    model = models.find((m) => m.id === (modelId ?? assigned?.id));
  function apply(next: Plan, label: string) {
    try {
      onChange(validatePlan(next), label);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <section className="catalogue-panel">
      <div>
        <span className="section-caption">CATÁLOGO FÍSICO</span>
        <h3>Modelos, interfaces y materiales.</h3>
        <p>
          Asigna hardware real para calcular puertos, alimentación, ópticas y
          presupuesto. Los equipos sin modelo conservan el perfil técnico del
          proyecto.
        </p>
      </div>
      <div className="catalogue-grid">
        <label>
          Equipo
          <select
            value={deviceId}
            onChange={(e) => {
              setDeviceId(e.target.value);
              setModelId(null);
              setPrice("");
            }}
          >
            {plan.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Modelo
          <select
            value={model?.id || ""}
            onChange={(e) => {
              setModelId(e.target.value);
              setPrice("");
            }}
          >
            <option value="">Sin asignar</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.manufacturer} {m.model}
              </option>
            ))}
          </select>
        </label>
        <label>
          Precio unitario cotizado ({budgetFor(plan).currency})
          <input
            type="number"
            min="0"
            step=".01"
            placeholder={
              model
                ? String(
                    budgetFor(plan).unitPrices[`model-${model.id}`] ??
                      "Sin cotizar",
                  )
                : "Sin cotizar"
            }
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
        <button
          className="button primary"
          onClick={() => {
            if (!device) return;
            const hardware = {
                ...selection,
                assignments: [
                  ...selection.assignments.filter(
                    (a) => a.deviceId !== device.id,
                  ),
                  ...(model
                    ? [{ deviceId: device.id, modelId: model.id }]
                    : []),
                ],
              },
              budget = budgetFor(plan);
            apply(
              {
                ...plan,
                hardware,
                budget: {
                  ...budget,
                  unitPrices: {
                    ...budget.unitPrices,
                    ...(model && price !== ""
                      ? { [`model-${model.id}`]: Number(price) }
                      : {}),
                  },
                },
              },
              "Asignar modelo de hardware",
            );
          }}
        >
          Guardar modelo y precio
        </button>
      </div>
      {model && (
        <div className="catalogue-spec">
          <b>
            {model.manufacturer} {model.model}
          </b>
          <span>
            {model.dimensionsMm.join(" × ")} mm · {model.maxWatts} W de equipo ·{" "}
            {model.poeBudgetWatts} W de PoE · {model.rackUnits} U
          </span>
          <ul>
            {model.ports.map((p, i) => (
              <li key={i}>
                {p.count} × {p.connector} · {p.speedsGbps.join("/")} Gb/s
                {p.poe
                  ? ` · PoE 802.3${p.poe} · ${p.wattsPerPort} W/puerto`
                  : ""}
              </li>
            ))}
          </ul>
          <p>{model.notes}</p>
          <small>
            Ficha consultada: {model.verifiedAt} ·{" "}
            {model.source || "Datos del usuario"}
          </small>
        </div>
      )}
      <details>
        <summary>Ópticas de los enlaces de fibra</summary>
        <p>
          Cada elección incorpora dos transceptores al listado de materiales. La
          revisión técnica comprueba formato, velocidad y alcance; hay que
          contrastar también el firmware y la matriz del fabricante.
        </p>
        {plan.links
          .filter((l) => l.medium === "fiber")
          .map((l) => (
            <label key={l.id}>
              {plan.devices.find((d) => d.id === l.from)?.label} →{" "}
              {plan.devices.find((d) => d.id === l.to)?.label} · {l.length} m
              <select
                value={
                  selection.optics.find((o) => o.linkId === l.id)?.modelId || ""
                }
                onChange={(e) =>
                  apply(
                    {
                      ...plan,
                      hardware: {
                        ...selection,
                        optics: [
                          ...selection.optics.filter((o) => o.linkId !== l.id),
                          ...(e.target.value
                            ? [{ linkId: l.id, modelId: e.target.value }]
                            : []),
                        ],
                      },
                    },
                    "Seleccionar óptica",
                  )
                }
              >
                <option value="">Óptica pendiente de elegir</option>
                {OPTICAL_CATALOGUE.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.model} · {o.fiber} · {o.reachM} m
                  </option>
                ))}
              </select>
            </label>
          ))}
      </details>
      <details>
        <summary>Añadir o editar un modelo propio</summary>
        <p>
          Introduce una ficha en JSON usando la estructura mostrada. Ancho,
          fondo y alto se expresan en milímetros; consumo en W y velocidades en
          Gb/s. Usa identificadores propios para conservar las asignaciones al
          editar.
        </p>
        <textarea
          aria-label="Ficha JSON del modelo propio"
          value={custom}
          rows={13}
          maxLength={30000}
          onChange={(e) => setCustom(e.target.value)}
          spellCheck={false}
        />
        <button
          className="button secondary"
          onClick={() => {
            try {
              const m = JSON.parse(custom),
                hardware = hardwareSelectionSchema.parse({
                  ...selection,
                  customModels: [
                    ...selection.customModels.filter((c) => c.id !== m.id),
                    m,
                  ],
                });
              apply({ ...plan, hardware }, "Guardar modelo propio");
            } catch (e) {
              onError(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          Guardar ficha propia
        </button>
        {selection.customModels.map((m) => (
          <div key={m.id} className="catalogue-custom-row">
            <span>
              {m.manufacturer} {m.model}
            </span>
            <button
              className="button secondary"
              onClick={() => setCustom(JSON.stringify(m, null, 2))}
            >
              Editar
            </button>
            <button
              className="button secondary"
              onClick={() => {
                if (confirm("¿Eliminar este modelo y quitar sus asignaciones?"))
                  apply(
                    {
                      ...plan,
                      hardware: {
                        ...selection,
                        assignments: selection.assignments.filter(
                          (a) => a.modelId !== m.id,
                        ),
                        customModels: selection.customModels.filter(
                          (c) => c.id !== m.id,
                        ),
                      },
                    },
                    "Eliminar modelo propio",
                  );
              }}
            >
              Eliminar
            </button>
          </div>
        ))}
      </details>
    </section>
  );
}

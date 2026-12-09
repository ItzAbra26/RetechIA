import { Coins, FileDown, Info, ReceiptText } from "lucide-react";
import type { BudgetSettings, Plan } from "../domain/types";
import { estimateCost } from "../domain/engineering";
import { validateBudgetSettings } from "../domain/schema";
import { useState } from "react";
export function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}
export default function BudgetPanel({
  plan,
  onChange,
  onReport,
}: {
  plan: Plan;
  onChange: (plan: Plan, label?: string) => void;
  onReport: () => void;
}) {
  const estimate = estimateCost(plan),
    settings = estimate.settings;
  const [error, setError] = useState("");
  function update(next: BudgetSettings) {
    try {
      onChange(
        { ...plan, budget: validateBudgetSettings(next) },
        "Actualizar presupuesto",
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function price(id: string, value: string) {
    const prices = { ...settings.unitPrices };
    if (value === "") delete prices[id];
    else prices[id] = Number(value);
    update({ ...settings, unitPrices: prices });
  }
  const money = (value: number) => formatMoney(value, settings.currency);
  return (
    <section className="content-page budget-page">
      <div className="content-heading">
        <div>
          <span className="section-caption">MATERIALES Y PRESUPUESTO</span>
          <h2>De la topología a una oferta trazable.</h2>
          <p>
            Cantidades calculadas a partir de tus equipos y recorridos. Precios
            introducidos por ti.
          </p>
        </div>
        <button className="button secondary" onClick={onReport}>
          <FileDown size={16} />
          Informe PDF
        </button>
      </div>
      <div
        className={`quote-status ${estimate.complete ? "complete" : "partial"}`}
      >
        <ReceiptText size={20} />
        <div>
          <b>
            {estimate.complete
              ? "Todas las partidas tienen precio"
              : "Presupuesto parcial"}
          </b>
          <span>
            {estimate.missingPrices
              ? `${estimate.missingPrices} partidas sin cotizar. Los importes visibles excluyen esos costes.`
              : "Los precios son estimaciones introducidas, pendientes de oferta y aceptación."}
          </span>
        </div>
        <strong>
          {money(estimate.total)}
          <small>
            {estimate.complete
              ? "Estimación con impuestos"
              : "Subtotal parcial con impuestos"}
          </small>
        </strong>
      </div>
      <div className="budget-layout">
        <div>
          <div className="table-wrap">
            <table className="budget-table">
              <thead>
                <tr>
                  <th>Material / equipo</th>
                  <th>Cantidad</th>
                  <th>Precio unitario</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                {estimate.lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      <b>{line.name}</b>
                      <small>{line.category}</small>
                      <details>
                        <summary>Cómo se calcula</summary>
                        <p>{line.basis}</p>
                      </details>
                    </td>
                    <td>
                      {line.quantity.toLocaleString("es-ES")} {line.unit}
                    </td>
                    <td>
                      <label className="price-input">
                        <input
                          aria-label={`Precio de ${line.name}`}
                          type="number"
                          min={0}
                          max={1000000000}
                          step={0.01}
                          placeholder="Sin cotizar"
                          value={line.unitPrice ?? ""}
                          onChange={(e) => price(line.id, e.target.value)}
                        />
                        <span>{settings.currency}</span>
                      </label>
                    </td>
                    <td>
                      <b className={line.subtotal === null ? "unquoted" : ""}>
                        {line.subtotal === null
                          ? "Sin cotizar"
                          : money(line.subtotal)}
                      </b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="notice budget-note">
            <Info size={18} />
            <p>
              Las cantidades son una previsión de compra. Catálogo, modelos,
              conectores, longitudes finales, licencias y consumos requieren
              revisión. Un precio vacío es desconocido; un cero introducido es
              un coste cero declarado por ti.
            </p>
          </div>
        </div>
        <aside className="estimate-settings">
          <div className="estimate-heading">
            <Coins size={18} />
            <h3>Condiciones de la oferta</h3>
          </div>
          <label className="field">
            Moneda
            <select
              aria-label="Moneda del presupuesto"
              value={settings.currency}
              onChange={(e) =>
                update({
                  ...settings,
                  currency: e.target.value as BudgetSettings["currency"],
                })
              }
            >
              {["EUR", "USD", "GBP"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <p className="help-text">
            Cambiar la moneda cambia la unidad, sin convertir importes mediante
            tipos de cambio.
          </p>
          <div className="field-grid">
            <label className="field">
              Horas de instalación
              <input
                aria-label="Horas de instalación"
                type="number"
                min={0}
                max={100000}
                step={0.5}
                value={settings.laborHours}
                onChange={(e) =>
                  update({ ...settings, laborHours: Number(e.target.value) })
                }
              />
            </label>
            <label className="field">
              Precio por hora
              <input
                aria-label="Precio por hora"
                type="number"
                min={0}
                max={1000000}
                step={0.01}
                value={settings.laborRate}
                onChange={(e) =>
                  update({ ...settings, laborRate: Number(e.target.value) })
                }
              />
            </label>
          </div>
          <div className="field-grid">
            <label className="field">
              Contingencia (%)
              <input
                aria-label="Contingencia"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={settings.contingencyPercent}
                onChange={(e) =>
                  update({
                    ...settings,
                    contingencyPercent: Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="field">
              Impuestos (%)
              <input
                aria-label="Impuestos"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={settings.taxPercent}
                onChange={(e) =>
                  update({ ...settings, taxPercent: Number(e.target.value) })
                }
              />
            </label>
          </div>
          <label className="field">
            Notas y procedencia de precios
            <textarea
              aria-label="Notas del presupuesto"
              rows={3}
              maxLength={3000}
              value={settings.notes}
              placeholder="Proveedor, fecha de la oferta, equipos aportados por el cliente…"
              onChange={(e) => update({ ...settings, notes: e.target.value })}
            />
          </label>
          <dl className="estimate-totals">
            <div>
              <dt>Material cotizado</dt>
              <dd>{money(estimate.materials)}</dd>
            </div>
            <div>
              <dt>Mano de obra</dt>
              <dd>{money(estimate.labor)}</dd>
            </div>
            <div>
              <dt>Contingencia</dt>
              <dd>{money(estimate.contingency)}</dd>
            </div>
            <div>
              <dt>Base</dt>
              <dd>{money(estimate.subtotal)}</dd>
            </div>
            <div>
              <dt>Impuestos</dt>
              <dd>{money(estimate.tax)}</dd>
            </div>
            <div className="grand-total">
              <dt>{estimate.complete ? "Total estimado" : "Total parcial"}</dt>
              <dd>{money(estimate.total)}</dd>
            </div>
          </dl>
          {error && (
            <p className="feedback error" role="alert">
              {error}
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}

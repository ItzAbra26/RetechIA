import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Info,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
} from "lucide-react";
import type { Plan, RFMeasurement, RFSettings } from "../domain/types";
import {
  calibrateRF,
  measurementComparison,
  measurementIsCurrent,
  parseMeasurementCsv,
  predictCoverage,
  rfSettingsFor,
} from "../domain/rf";
import { validateRFMeasurements, validateRFSettings } from "../domain/schema";
import { RF_COLOR_STOPS, rssiColor } from "../domain/rf-colors";
import "./coverage.css";
import { roomPath } from "../domain/geometry";
import RadioProfiles from "./RadioProfiles";

type Props = {
  plan: Plan;
  floor: number;
  onChange: (plan: Plan, label?: string) => void;
  onError: (message: string) => void;
};
type NumericField = Exclude<keyof RFSettings, "band">;
type Inspection = {
  kind: "prediction" | "measurement";
  x: number;
  z: number;
  rssi: number;
  ap: string;
  source?: string;
  status?: string;
};
const PAGE_SIZE = 100;
const FIELD_LABELS: {
  key: NumericField;
  label: string;
  step: number;
  min?: number;
  max?: number;
}[] = [
  { key: "txPowerDbm", label: "Potencia de transmisión (dBm)", step: 1 },
  { key: "pathLossExponent", label: "Exponente de pérdida", step: 0.1 },
  {
    key: "wallLossDb",
    label: "Referencia de pérdidas en muros (base 6 dB)",
    step: 0.5,
  },
  { key: "floorLossDb", label: "Pérdida por forjado (dB)", step: 0.5 },
  { key: "apHeight", label: "Altura del AP (m)", step: 0.1 },
  { key: "receiverHeight", label: "Altura del receptor (m)", step: 0.1 },
  { key: "targetDbm", label: "Objetivo de señal (dBm)", step: 1 },
  { key: "gridStep", label: "Paso de malla solicitado (m)", step: 0.25 },
];
const MODEL_FIELDS: (keyof RFSettings)[] = [
  "band",
  "txPowerDbm",
  "pathLossExponent",
  "wallLossDb",
  "floorLossDb",
  "apHeight",
  "receiverHeight",
];
const RAMP = `linear-gradient(90deg,${RF_COLOR_STOPS.map((stop) => `${stop.color} ${((stop.value + 100) / 70) * 100}%`).join(",")})`;
const NUMBER_FORMATTERS = new Map<number, Intl.NumberFormat>();
function number(value: number, digits = 1) {
  let formatter = NUMBER_FORMATTERS.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("es-ES", {
      maximumFractionDigits: digits,
    });
    NUMBER_FORMATTERS.set(digits, formatter);
  }
  return formatter.format(value);
}
function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
function metric(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${number(value)} dB`
    : "Sin datos";
}
function draftFor(settings: RFSettings): Record<keyof RFSettings, string> {
  return Object.fromEntries(
    Object.entries(settings).map(([key, value]) => [key, String(value)]),
  ) as Record<keyof RFSettings, string>;
}
function comparisonSignature(plan: Plan) {
  const settings = rfSettingsFor(plan);
  return JSON.stringify([
    plan.id,
    [MODEL_FIELDS.map((key) => settings[key]), settings.calibrationOffsetDb],
    plan.devices
      .filter((device) => device.type === "ap")
      .map((device) => [device.id, device.x, device.z, device.floor]),
    plan.measurements ?? [],
  ]);
}

export default function CoveragePanel({
  plan,
  floor,
  onChange,
  onError,
}: Props) {
  const settings = rfSettingsFor(plan);
  const settingsKey = JSON.stringify(settings);
  const prediction = useMemo(() => predictCoverage(plan, floor), [plan, floor]);
  const cells = prediction.apCount ? prediction.cells : [];
  const comparison = useMemo(() => measurementComparison(plan), [plan]);
  const measurements = plan.measurements ?? [];
  const compatibleIds = useMemo(
    () =>
      new Set(
        (plan.measurements ?? [])
          .filter((point) => measurementIsCurrent(point, plan))
          .map((point) => point.id),
      ),
    [plan],
  );
  const currentSignature = useMemo(() => comparisonSignature(plan), [plan]);
  const aps = plan.devices.filter((device) => device.type === "ap");
  const floorAps = aps.filter((device) => device.floor === floor);
  const rooms = plan.design.rooms.filter((room) => room.floor === floor);
  const floorMeasurements = measurements.filter(
    (point) => point.floor === floor,
  );
  const [draft, setDraft] = useState(() => draftFor(settings));
  const [defaultAp, setDefaultAp] = useState(aps[0]?.id ?? "");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const [tableKind, setTableKind] = useState<"prediction" | "measurement">(
    "prediction",
  );
  const [page, setPage] = useState(0);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [calibration, setCalibration] = useState<{
    result: ReturnType<typeof calibrateRF>;
    signature: string;
  } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const importInFlight = useRef(false);
  const latestPlan = useRef(plan);
  latestPlan.current = plan;
  const mapBox = useRef<HTMLDivElement>(null);
  const [mapWidth, setMapWidth] = useState(800);
  const chartId = useId();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => setDraft(draftFor(settings)), [plan.id, settingsKey]);
  useEffect(() => {
    if (!aps.some((ap) => ap.id === defaultAp)) setDefaultAp(aps[0]?.id ?? "");
  }, [plan.devices, defaultAp]);
  useEffect(() => {
    setPage(0);
    setInspection(null);
  }, [floor, tableKind, plan.id, settingsKey, measurements.length]);
  useEffect(() => {
    const element = mapBox.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setMapWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [plan.id, prediction.apCount > 0]);

  const width = plan.brief.width,
    depth = plan.brief.depth;
  const padding = Math.max(
    (width * 38) / Math.max(180, mapWidth - 76),
    (depth * 38) / (690 - 76),
  );
  const scale = Math.min(
    mapWidth / (width + 2 * padding),
    690 / (depth + 2 * padding),
  );
  const font = 11 / scale,
    radius = 6 / scale;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const apLabel = (id: string | null) =>
    aps.find((ap) => ap.id === id)?.label ?? (id || "Sin AP");
  const pointStatus = (point: RFMeasurement) =>
    compatibleIds.has(point.id)
      ? "Compatible"
      : point.band !== settings.band
        ? "Otra banda"
        : "AP movido o ausente";
  const pointTitle = (point: RFMeasurement) =>
    `Medición importada: x ${number(point.x, 2)} m; z ${number(point.z, 2)} m; RSSI ${number(point.rssiDbm)} dBm; ${point.band} GHz; ${apLabel(point.apId)}; origen ${point.source}; ${pointStatus(point)}`;
  const activeCalibration =
    calibration?.signature === currentSignature ? calibration.result : null;
  const rowCount =
    tableKind === "prediction" ? cells.length : floorMeasurements.length;
  const pageCount = Math.max(1, Math.ceil(rowCount / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  function fail(value: unknown) {
    const text = errorText(value);
    setError(text);
    setMessage("");
    onError(text);
  }
  function inspectMeasurement(point: RFMeasurement) {
    setInspection({
      kind: "measurement",
      x: point.x,
      z: point.z,
      rssi: point.rssiDbm,
      ap: apLabel(point.apId),
      source: point.source,
      status: pointStatus(point),
    });
  }
  function applySettings(event: React.FormEvent) {
    event.preventDefault();
    try {
      const values = Object.fromEntries(
        FIELD_LABELS.map((field) => {
          if (!draft[field.key].trim())
            throw new Error(`Completa el campo «${field.label}».`);
          return [field.key, Number(draft[field.key])];
        }),
      );
      const next = validateRFSettings({
        ...settings,
        ...values,
        band: draft.band,
      });
      const modelChanged = MODEL_FIELDS.some(
        (key) => next[key] !== settings[key],
      );
      if (modelChanged) next.calibrationOffsetDb = 0;
      onChange({ ...plan, rf: next }, "Actualizar modelo RF");
      setError("");
      setMessage("Parámetros de la estimación actualizados.");
      if (modelChanged) setCalibration(null);
    } catch (value) {
      fail(value);
    }
  }
  async function importCsv(file: File | undefined) {
    if (!file || importInFlight.current) return;
    importInFlight.current = true;
    setImporting(true);
    setMessage("");
    setError("");
    try {
      if (file.size > 20_000_000)
        throw new Error("El CSV supera el límite de 20 MB.");
      if (!defaultAp || !aps.some((ap) => ap.id === defaultAp))
        throw new Error(
          "Selecciona un punto de acceso para las filas sin apId.",
        );
      const text = await file.text();
      if (!alive.current || latestPlan.current.id !== plan.id) return;
      const parsed = parseMeasurementCsv(
        text,
        plan,
        defaultAp,
        settings.band,
        file.name,
      );
      const currentPlan = latestPlan.current;
      if ((currentPlan.measurements?.length ?? 0) + parsed.length > 10000)
        throw new Error(
          "El proyecto admite hasta 10.000 mediciones. Revisa el archivo o borra las mediciones anteriores antes de importar otra campaña.",
        );
      const next = validateRFMeasurements(
        [...(currentPlan.measurements ?? []), ...parsed],
        currentPlan.brief,
        currentPlan.devices,
      );
      onChange(
        { ...currentPlan, measurements: next },
        "Importar mediciones Wi-Fi",
      );
      setTableKind("measurement");
      setPage(0);
      setCalibration(null);
      setMessage(
        `${parsed.length} mediciones importadas de ${file.name}. Revisa su planta, banda y AP antes de calibrar.`,
      );
    } catch (value) {
      if (alive.current && latestPlan.current.id === plan.id) fail(value);
    } finally {
      importInFlight.current = false;
      if (alive.current) setImporting(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  function calibrate() {
    try {
      const result = calibrateRF(plan);
      const next = { ...plan, rf: validateRFSettings(result.settings) };
      onChange(next, "Calibrar desfase RF con mediciones");
      setCalibration({ result, signature: comparisonSignature(next) });
      setError("");
      setMessage(
        "Desfase calibrado con datos importados. El contraste reservado se muestra por separado; no certifica la cobertura del edificio.",
      );
    } catch (value) {
      fail(value);
    }
  }
  return (
    <section
      className="content-page coverage-page"
      data-testid="coverage-panel"
    >
      <div className="content-heading">
        <div>
          <span className="section-caption">COBERTURA Wi-Fi Y MEDICIONES</span>
          <h2>Cobertura que puedes contrastar.</h2>
          <p>
            RSSI estimado por planta, con parámetros editables y contraste
            frente a tus mediciones.
          </p>
        </div>
        <span className="coverage-estimate-badge">
          <Activity size={16} />
          Estimación preliminar
        </span>
      </div>
      <div className="coverage-scope">
        <Info size={20} />
        <p>
          <b>Modelo de propagación, no medición.</b> El color representa una
          predicción en dBm. Los anillos representan valores importados por ti.
          Los perfiles de radio permiten estimar interferencia y capacidad; las
          estimaciones se contrastan con mediciones de campo.
        </p>
      </div>
      <div className="coverage-summary">
        <div>
          <Target size={19} />
          <strong data-testid="coverage-percent">
            {prediction.coveragePercent === null
              ? "Sin estimación"
              : `${number(prediction.coveragePercent)} %`}
          </strong>
          <span>Área estimada con RSSI ≥ {number(settings.targetDbm)} dBm</span>
        </div>
        <div>
          <Radio size={19} />
          <strong>{prediction.apCount} AP</strong>
          <span>Considerados en el edificio · banda {settings.band} GHz</span>
        </div>
        <div>
          <Activity size={19} />
          <strong>{comparison.validCount} medidas compatibles</strong>
          <span>
            {comparison.staleCount} fuera de la configuración actual
            (banda/posición)
          </span>
        </div>
      </div>
      <RadioProfiles
        plan={plan}
        floor={floor}
        onChange={onChange}
        onError={onError}
      />
      <p className="editor-note">
        Área de la malla que satisface la demanda configurada:{" "}
        {prediction.capacitySatisfiedPercent?.toFixed(1) ?? "—"} %.
        Interferencia y capacidad calculadas, sin garantía de caudal.
      </p>
      <details className="catalogue-panel">
        <summary>
          Interferencia y capacidad por punto · primeras 100 celdas
        </summary>
        <p>
          El JSON de análisis Wi-Fi incluye todas las celdas. La demanda
          corresponde al total de clientes configurado en la radio del AP
          servido.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>X / Z (m)</th>
                <th>AP</th>
                <th>SINR (dB)</th>
                <th>Capacidad (Mb/s)</th>
                <th>Demanda (Mb/s)</th>
              </tr>
            </thead>
            <tbody>
              {prediction.cells.slice(0, 100).map((cell, i) => (
                <tr key={i}>
                  <td>
                    {(cell.x + cell.width / 2).toFixed(1)} /{" "}
                    {(cell.z + cell.depth / 2).toFixed(1)}
                  </td>
                  <td>{cell.apId || "—"}</td>
                  <td>{cell.sinrDb?.toFixed(1) ?? "—"}</td>
                  <td>{cell.capacityMbps?.toFixed(1) ?? "—"}</td>
                  <td>{cell.demandMbps?.toFixed(1) ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <div className="coverage-layout">
        <div className="coverage-main">
          <section
            className="coverage-map-card"
            aria-label="Mapa de señal por planta"
          >
            <div className="coverage-map-heading">
              <div>
                <h3>Planta {floor + 1} · señal estimada</h3>
                <p>
                  {cells.length} celdas · paso efectivo{" "}
                  {number(prediction.step, 2)} m · posiciones en metros
                </p>
              </div>
              <span className="coverage-band">{settings.band} GHz</span>
            </div>
            {!prediction.apCount ? (
              <div className="coverage-empty" role="status">
                <Radio size={36} />
                <h3>No hay puntos de acceso en este proyecto.</h3>
                <p>
                  Activa Wi-Fi en un nuevo diseño para colocar AP. Sin
                  transmisores no se representa una cobertura ficticia.
                </p>
              </div>
            ) : (
              <div ref={mapBox} className="coverage-svg-box">
                <svg
                  viewBox={`${-padding} ${-padding} ${width + 2 * padding} ${depth + 2 * padding}`}
                  role="img"
                  aria-labelledby={`${chartId}-title ${chartId}-description`}
                  data-testid="coverage-map"
                >
                  <title id={`${chartId}-title`}>
                    Estimación preliminar de RSSI de la planta {floor + 1},
                    banda {settings.band} GHz
                  </title>
                  <desc id={`${chartId}-description`}>
                    Rectángulos azules: RSSI predicho entre -100 y -30 dBm.
                    Contornos: salas. Símbolos blancos numerados: AP de esta
                    planta. Anillos huecos: mediciones importadas. La tabla
                    inferior ofrece todos los valores con teclado.
                  </desc>
                  <rect
                    x={0}
                    y={0}
                    width={width}
                    height={depth}
                    fill="#f1f5f9"
                  />
                  <g
                    className="coverage-cell-layer"
                    shapeRendering="crispEdges"
                  >
                    {cells.map((cell, index) => (
                      <rect
                        key={index}
                        x={cell.x}
                        y={cell.z}
                        width={cell.width}
                        height={cell.depth}
                        fill={rssiColor(cell.rssiDbm)}
                        onClick={() =>
                          setInspection({
                            kind: "prediction",
                            x: cell.x + cell.width / 2,
                            z: cell.z + cell.depth / 2,
                            rssi: cell.rssiDbm,
                            ap: apLabel(cell.apId),
                          })
                        }
                      >
                        <title>{`Estimación: x ${number(cell.x + cell.width / 2, 2)} m, z ${number(cell.z + cell.depth / 2, 2)} m, ${number(cell.rssiDbm)} dBm, ${apLabel(cell.apId)}`}</title>
                      </rect>
                    ))}
                  </g>
                  <g className="coverage-room-layer" pointerEvents="none">
                    {rooms.map((room) => {
                      const showLabel =
                        room.width * scale > 68 && room.depth * scale > 24;
                      const text = room.name.slice(
                        0,
                        Math.max(5, Math.floor((room.width * scale) / 7)),
                      );
                      return (
                        <g key={room.id}>
                          <path
                            d={roomPath(room)}
                            fill="none"
                            stroke="#334155"
                            strokeWidth={1}
                            vectorEffect="non-scaling-stroke"
                          />
                          {showLabel && (
                            <>
                              <rect
                                x={room.x + 0.12}
                                y={room.z + 0.12}
                                width={Math.min(
                                  room.width - 0.24,
                                  text.length * font * 0.58 + font * 0.6,
                                )}
                                height={font * 1.6}
                                rx={font * 0.25}
                                fill="white"
                                fillOpacity={0.9}
                              />
                              <text
                                x={room.x + 0.12 + font * 0.3}
                                y={room.z + 0.12 + font * 1.12}
                                fontSize={font}
                                fill="#27354c"
                              >
                                {text}
                              </text>
                            </>
                          )}
                        </g>
                      );
                    })}
                  </g>
                  <g className="coverage-measurement-layer">
                    {floorMeasurements.map((point) => (
                      <g key={point.id}>
                        <circle
                          cx={point.x}
                          cy={point.z}
                          r={radius * 0.8}
                          fill="none"
                          stroke="white"
                          strokeWidth={5}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                        <circle
                          cx={point.x}
                          cy={point.z}
                          r={radius * 0.8}
                          fill="none"
                          stroke={
                            compatibleIds.has(point.id) ? "#0f172a" : "#64748b"
                          }
                          strokeWidth={2}
                          strokeDasharray={
                            compatibleIds.has(point.id) ? undefined : "3 2"
                          }
                          vectorEffect="non-scaling-stroke"
                          onClick={() => inspectMeasurement(point)}
                          aria-label={pointTitle(point)}
                        >
                          <title>{pointTitle(point)}</title>
                        </circle>
                        <circle
                          cx={point.x}
                          cy={point.z}
                          r={12 / scale}
                          fill="transparent"
                          onClick={() => inspectMeasurement(point)}
                        >
                          <title>{pointTitle(point)}</title>
                        </circle>
                      </g>
                    ))}
                  </g>
                  <g className="coverage-ap-layer">
                    {floorAps.map((ap, index) => (
                      <g
                        key={ap.id}
                        aria-label={`${ap.label}, x ${number(ap.x)} m, z ${number(ap.z)} m`}
                      >
                        <circle
                          cx={ap.x}
                          cy={ap.z}
                          r={radius * 1.15}
                          fill="white"
                          stroke="#1e40af"
                          strokeWidth={2}
                          vectorEffect="non-scaling-stroke"
                        />
                        <text
                          x={ap.x}
                          y={ap.z + font * 0.36}
                          textAnchor="middle"
                          fontSize={font}
                          fontWeight={700}
                          fill="#1e40af"
                        >
                          {index + 1}
                        </text>
                        <title>{`${ap.label}, planta ${ap.floor + 1}, x ${number(ap.x, 2)} m, z ${number(ap.z, 2)} m`}</title>
                      </g>
                    ))}
                  </g>
                  <rect
                    x={0}
                    y={0}
                    width={width}
                    height={depth}
                    fill="none"
                    stroke="#475569"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                  {ticks.map((tick) => (
                    <g key={tick} fill="#64748b" fontSize={font}>
                      <text
                        x={width * tick}
                        y={depth + padding * 0.52}
                        textAnchor="middle"
                      >
                        {number(width * tick)}
                      </text>
                      <text
                        x={-padding * 0.28}
                        y={depth * tick + font * 0.35}
                        textAnchor="end"
                      >
                        {number(depth * tick)}
                      </text>
                    </g>
                  ))}
                  <text
                    x={width}
                    y={depth + padding * 0.88}
                    textAnchor="end"
                    fontSize={font}
                    fill="#64748b"
                  >
                    X · m
                  </text>
                  <text
                    x={-padding * 0.28}
                    y={-padding * 0.38}
                    textAnchor="end"
                    fontSize={font}
                    fill="#64748b"
                  >
                    Z · m
                  </text>
                </svg>
              </div>
            )}
            <div
              className="coverage-legend"
              aria-label="Escala continua de RSSI estimado"
            >
              <div className="coverage-legend-title">
                <b>RSSI estimado · dBm</b>
                <span>Más negativo = menor señal</span>
              </div>
              <div className="coverage-ramp" style={{ background: RAMP }}>
                <i
                  className="coverage-target"
                  style={{
                    left: `${Math.max(0, Math.min(100, ((settings.targetDbm + 100) / 70) * 100))}%`,
                  }}
                  aria-label={`Objetivo ${settings.targetDbm} dBm`}
                />
              </div>
              <div className="coverage-ramp-ticks">
                {RF_COLOR_STOPS.map(({ value }) => (
                  <span
                    key={value}
                    style={{ left: `${((value + 100) / 70) * 100}%` }}
                  >
                    {value}
                  </span>
                ))}
              </div>
              <div className="coverage-legend-notes">
                <span>
                  <i className="coverage-measured-key" />
                  Medición importada
                </span>
                <span>
                  <i className="coverage-stale-key" />
                  Excluida del contraste
                </span>
                <b>Objetivo: {number(settings.targetDbm)} dBm</b>
              </div>
              <p>
                La escala de color se recorta en −100 y −30 dBm; los valores
                exactos permanecen en la tabla.{" "}
                {floorAps
                  .map((ap, index) => `${index + 1}: ${ap.label}`)
                  .join(" · ")}
              </p>
            </div>
            <div className="coverage-inspection" aria-live="polite">
              {inspection ? (
                <>
                  <b>
                    {inspection.kind === "measurement"
                      ? "Medición importada"
                      : "Estimación del modelo"}
                    : {number(inspection.rssi)} dBm
                  </b>
                  <span>
                    x {number(inspection.x, 2)} m · z {number(inspection.z, 2)}{" "}
                    m · {inspection.ap}
                    {inspection.source ? ` · ${inspection.source}` : ""}
                    {inspection.status ? ` · ${inspection.status}` : ""}
                  </span>
                </>
              ) : (
                <>
                  <b>Inspecciona una celda o una medición.</b>
                  <span>
                    Pulsa el mapa o usa los botones de la tabla para consultar
                    un valor.
                  </span>
                </>
              )}
            </div>
          </section>
          <section className="coverage-data-card">
            <div className="coverage-data-heading">
              <div>
                <h3>Valores de la planta {floor + 1}</h3>
                <p>
                  Tabla accesible con todos los puntos, en páginas de{" "}
                  {PAGE_SIZE} filas.
                </p>
              </div>
              <select
                aria-label="Datos de la tabla RF"
                value={tableKind}
                onChange={(event) =>
                  setTableKind(event.target.value as typeof tableKind)
                }
              >
                <option value="prediction">Predicción ({cells.length})</option>
                <option value="measurement">
                  Mediciones importadas ({floorMeasurements.length})
                </option>
              </select>
            </div>
            <div className="coverage-table-scroll">
              <table className="coverage-table">
                <caption>
                  {tableKind === "prediction"
                    ? "RSSI estimado en el centro de cada celda"
                    : "Mediciones importadas; los puntos incompatibles se conservan pero no se usan al calibrar"}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Punto</th>
                    <th scope="col">X · m</th>
                    <th scope="col">Z · m</th>
                    <th scope="col">RSSI · dBm</th>
                    <th scope="col">AP</th>
                    <th scope="col">
                      {tableKind === "prediction" ? "Tipo" : "Banda / origen"}
                    </th>
                    <th scope="col">Consultar</th>
                  </tr>
                </thead>
                <tbody>
                  {tableKind === "prediction"
                    ? cells
                        .slice(start, start + PAGE_SIZE)
                        .map((cell, index) => (
                          <tr key={start + index}>
                            <th scope="row">Celda {start + index + 1}</th>
                            <td>{number(cell.x + cell.width / 2, 2)}</td>
                            <td>{number(cell.z + cell.depth / 2, 2)}</td>
                            <td>{number(cell.rssiDbm)}</td>
                            <td>{apLabel(cell.apId)}</td>
                            <td>Estimación</td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() =>
                                  setInspection({
                                    kind: "prediction",
                                    x: cell.x + cell.width / 2,
                                    z: cell.z + cell.depth / 2,
                                    rssi: cell.rssiDbm,
                                    ap: apLabel(cell.apId),
                                  })
                                }
                                aria-label={`Inspeccionar celda ${start + index + 1}`}
                              >
                                Ver valor
                              </button>
                            </td>
                          </tr>
                        ))
                    : floorMeasurements
                        .slice(start, start + PAGE_SIZE)
                        .map((point, index) => (
                          <tr key={point.id}>
                            <th scope="row">
                              Medida {start + index + 1}
                              <small
                                className={
                                  compatibleIds.has(point.id)
                                    ? "coverage-compatible"
                                    : "coverage-excluded"
                                }
                              >
                                {pointStatus(point)}
                              </small>
                            </th>
                            <td>{number(point.x, 2)}</td>
                            <td>{number(point.z, 2)}</td>
                            <td>{number(point.rssiDbm)}</td>
                            <td>{apLabel(point.apId)}</td>
                            <td>
                              {point.band} GHz<small>{point.source}</small>
                            </td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => inspectMeasurement(point)}
                                aria-label={`Inspeccionar medida ${start + index + 1}`}
                              >
                                Ver valor
                              </button>
                            </td>
                          </tr>
                        ))}
                  {!rowCount && (
                    <tr>
                      <td colSpan={7} className="coverage-table-empty">
                        {tableKind === "measurement"
                          ? "No hay mediciones importadas en esta planta. Importa un CSV para contrastar la estimación."
                          : "No hay predicciones sin puntos de acceso."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="coverage-pagination">
              <span>
                {rowCount
                  ? `${start + 1}–${Math.min(start + PAGE_SIZE, rowCount)} de ${rowCount}`
                  : "0 puntos"}
              </span>
              <div>
                <button
                  className="icon-button"
                  aria-label="Página RF anterior"
                  disabled={!currentPage}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <span>
                  Página {currentPage + 1} de {pageCount}
                </span>
                <button
                  className="icon-button"
                  aria-label="Página RF siguiente"
                  disabled={currentPage + 1 >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>
          </section>
        </div>
        <aside className="coverage-sidebar">
          <form className="coverage-settings-card" onSubmit={applySettings}>
            <h3>
              <SlidersHorizontal size={17} />
              Parámetros del modelo
            </h3>
            <label className="field">
              Banda de frecuencia
              <select
                aria-label="Banda RF"
                value={draft.band}
                onChange={(event) =>
                  setDraft({ ...draft, band: event.target.value })
                }
              >
                <option value="2.4">2,4 GHz</option>
                <option value="5">5 GHz</option>
                <option value="6">6 GHz</option>
              </select>
            </label>
            <div className="coverage-fields">
              {FIELD_LABELS.map((field) => (
                <label className="field" key={field.key}>
                  {field.label}
                  <input
                    type="number"
                    required
                    step={field.step}
                    value={draft[field.key]}
                    aria-label={field.label}
                    onChange={(event) =>
                      setDraft({ ...draft, [field.key]: event.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="coverage-small">
              −67 dBm es un ejemplo habitual de objetivo para voz, no un
              criterio universal. Ajusta el umbral al uso y a los dispositivos
              previstos.
            </p>
            <button className="button primary" type="submit">
              Aplicar parámetros
            </button>
            <div className="coverage-offset">
              <span>Ajuste del modelo (dB)</span>
              <b>
                {settings.calibrationOffsetDb > 0 ? "+" : ""}
                {number(settings.calibrationOffsetDb)} dB
              </b>
            </div>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                const next = rfSettingsFor({ ...plan, rf: undefined });
                onChange({ ...plan, rf: next }, "Restablecer modelo RF");
                setCalibration(null);
                setError("");
                setMessage(
                  "Parámetros RF restablecidos. Las mediciones se conservan.",
                );
              }}
            >
              <RotateCcw size={14} />
              Restablecer parámetros
            </button>
          </form>
          <section className="coverage-survey-card">
            <h3>
              <FileUp size={17} />
              Mediciones de campo
            </h3>
            <p>
              Importa datos obtenidos por ti. No se crean mediciones de ejemplo
              ni se presupone que el mapa esté validado.
            </p>
            <label className="field">
              AP por defecto del CSV
              <select
                aria-label="AP por defecto del CSV"
                value={defaultAp}
                disabled={!aps.length}
                onChange={(event) => setDefaultAp(event.target.value)}
              >
                {!aps.length && <option value="">Sin puntos de acceso</option>}
                {aps.map((ap) => (
                  <option value={ap.id} key={ap.id}>
                    {ap.label} · planta {ap.floor + 1}
                  </option>
                ))}
              </select>
            </label>
            <p className="coverage-small">
              CSV básico: banda {settings.band} GHz; las filas con{" "}
              <code>apId</code> usan ese AP y las demás, el seleccionado. El CSV
              exportado por ReTech.IA conserva la banda y la posición histórica
              de cada AP.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv,text/plain"
              aria-label="Importar mediciones CSV"
              className="coverage-file-input"
              onChange={(event) => void importCsv(event.target.files?.[0])}
            />
            <button
              type="button"
              className="button secondary"
              disabled={!aps.length || importing}
              onClick={() => fileInput.current?.click()}
            >
              <FileUp size={15} />
              {importing ? "Importando…" : "Importar CSV"}
            </button>
            <details className="coverage-csv-format">
              <summary>Formato del archivo</summary>
              <p>
                Formato básico: CSV UTF-8 con cabecera{" "}
                <code>x,z,floor,rssi</code> y <code>apId</code> opcional.
                Coordenadas en metros, planta desde 1 y RSSI en dBm. Máximo 20
                MB y 10.000 mediciones por proyecto.
              </p>
              <pre>x,z,floor,rssi{"\n"}2,3,1,-62</pre>
              <p>
                La fila es solo un ejemplo del formato. El importador registra
                la posición del AP para detectar si después se mueve.
              </p>
              <p>
                También puedes reimportar <code>mediciones-wifi.csv</code>{" "}
                exportado por el proyecto. Ese formato conserva la banda, el AP
                y su posición registrada por fila; los puntos fuera de la
                configuración actual se mantienen excluidos del contraste.
              </p>
            </details>
            <div className="coverage-comparison">
              <span>Contraste con medidas compatibles · todo el edificio</span>
              <div>
                <b>MAE {metric(comparison.mae)}</b>
                <b>RMSE {metric(comparison.rmse)}</b>
              </div>
              <small>
                {comparison.validCount
                  ? `${comparison.validCount} puntos en la banda actual, con el AP en su posición registrada.`
                  : "Sin mediciones compatibles: no se estima un error de validación."}
              </small>
            </div>
            {comparison.staleCount > 0 && (
              <div className="coverage-stale-notice">
                <AlertTriangle size={17} />
                <p>
                  {comparison.staleCount} mediciones fuera de la configuración
                  actual (banda/posición). Repite la medición si has movido el
                  AP; el dato histórico se conserva.
                  {settings.calibrationOffsetDb !== 0 &&
                    " El ajuste del modelo se conserva como hipótesis; no está validado para la nueva configuración con esos puntos."}
                </p>
              </div>
            )}
            <button
              type="button"
              className="button primary"
              disabled={comparison.validCount < 5}
              onClick={calibrate}
            >
              Calibrar desfase con mediciones
            </button>
            <p className="coverage-small">
              Se necesitan al menos 5 puntos compatibles. Una parte se reserva
              para contrastar el ajuste; con pocas muestras el resultado sigue
              siendo preliminar.
            </p>
            {activeCalibration && (
              <div
                className="coverage-calibration"
                data-testid="coverage-calibration"
              >
                <b>Contraste reservado del ajuste</b>
                <span>MAE antes: {metric(activeCalibration.maeBefore)}</span>
                <span>MAE después: {metric(activeCalibration.maeAfter)}</span>
                <small>
                  {activeCalibration.trainingCount} puntos de entrenamiento ·{" "}
                  {activeCalibration.validationCount} de validación · corrección{" "}
                  {number(activeCalibration.offsetDb)} dB
                </small>
                <p>
                  {typeof activeCalibration.maeAfter === "number" &&
                  typeof activeCalibration.maeBefore === "number" &&
                  activeCalibration.maeAfter > activeCalibration.maeBefore
                    ? "El error reservado ha aumentado. Revisa los parámetros y la campaña de medición."
                    : "Este contraste usa una partición interna de las mismas mediciones, no un estudio independiente; no garantiza el mismo error en otras zonas."}
                </p>
              </div>
            )}
            <button
              type="button"
              className="text-button coverage-clear"
              disabled={!measurements.length}
              onClick={() => {
                onChange(
                  {
                    ...plan,
                    measurements: [],
                    rf: { ...settings, calibrationOffsetDb: 0 },
                  },
                  "Borrar mediciones Wi-Fi",
                );
                setCalibration(null);
                setError("");
                setMessage(
                  "Mediciones eliminadas y corrección de calibración restablecida. Puedes deshacer esta acción.",
                );
              }}
            >
              <Trash2 size={14} />
              Borrar mediciones ({measurements.length})
            </button>
          </section>
        </aside>
      </div>
      {error && (
        <p className="coverage-error" data-testid="coverage-error">
          {error}
        </p>
      )}
      {message && (
        <p className="coverage-message" role="status">
          {message}
        </p>
      )}
      <details className="coverage-method">
        <summary>
          <Info size={16} />
          Método y límites de esta estimación
        </summary>
        <div>
          <p>
            Modelo logarítmico de pérdida de propagación, con distancia
            tridimensional y atenuación por paredes y plantas del diseño. El
            mapa toma el AP con mayor señal predicha en cada celda. El
            porcentaje se pondera por la superficie de las celdas, no por su
            número.
          </p>
          <code>
            RSSI ≈ Ptx − pérdida a 1 m − 10·n·log10(distancia) − pérdidas de
            paredes/forjados + corrección
          </code>
          <p>
            No incorpora patrones de antena, materiales medidos, interferencia,
            ocupación de canales, ruido, reflexiones ni carga de clientes. Las
            paredes se deducen de las salas conceptuales. La calibración ajusta
            un desfase global con tus mediciones y separa entrenamiento y
            validación; no identifica los materiales ni certifica una
            instalación.
          </p>
          <p>
            El RSSI representa potencia de señal en dBm. No equivale a SNR,
            ancho de banda disponible ni velocidad de transmisión. Las
            mediciones de otra banda o de AP movidos se excluyen de la
            comparación y del ajuste.
          </p>
        </div>
      </details>
    </section>
  );
}

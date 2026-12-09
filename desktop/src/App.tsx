import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, FormEvent } from "react";
import { version as appVersion } from "../package.json";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Box,
  Building2,
  Cable,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Cpu,
  FileCode2,
  FileText,
  FolderOpen,
  House,
  KeyRound,
  Layers3,
  LoaderCircle,
  Monitor,
  Network,
  Plus,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings2,
  Undo2,
  Redo2,
  FileDown,
  Library,
  PencilRuler,
  ClipboardCheck,
  Coins,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wifi,
  X,
  Zap,
  Wrench,
  Bot,
} from "lucide-react";
import type {
  AISettings,
  Brief,
  Device,
  Plan,
  Provider,
  SettingsStatus,
  FloorPlanAttachment,
} from "./domain/types";
import { sampleBrief } from "./domain/sample";
import { createLocalDesign, createPlan } from "./domain/planner";
import { validateBrief, validateDesign, validatePlan } from "./domain/schema";
import { buildExportFiles } from "./domain/export";
import BuildingScene from "./components/BuildingScene";
import FloorEditor from "./components/FloorEditor";
import EngineeringPanel from "./components/EngineeringPanel";
import BudgetPanel from "./components/BudgetPanel";
import CataloguePanel from "./components/CataloguePanel";
import DiscoveryPanel from "./components/DiscoveryPanel";
import CoveragePanel from "./components/CoveragePanel";
import ProjectLibrary from "./components/ProjectLibrary";
import CLIConnection from "./components/CLIConnection";
import type { AssistantAction } from "./domain/assistant";
import { useProjectHistory } from "./hooks/useProjectHistory";
import { buildReportHtml } from "./domain/report";
import { auditPlan } from "./domain/engineering";
import "./professional.css";
import FloorPlanImporter from "./components/FloorPlanImporter";
import {
  disposePlanSources,
  validatePlanAttachments,
} from "./services/floorPlans";
import type { PlanDraft } from "./services/floorPlans";
import { validateFloorPlanReferences } from "./domain/schema";

const OperationsPanel = lazy(() => import("./components/OperationsPanel"));
const AssistantPanel = lazy(() => import("./components/AssistantPanel"));
type Tab =
  | "scene"
  | "editor"
  | "network"
  | "inventory"
  | "coverage"
  | "engineering"
  | "budget"
  | "operations"
  | "assistant"
  | "docs";
const tabs = [
  { id: "scene", label: "Vista 3D", icon: Box },
  { id: "editor", label: "Editor 2D", icon: PencilRuler },
  { id: "network", label: "Plan de red", icon: Network },
  { id: "inventory", label: "Equipamiento", icon: Server },
  { id: "engineering", label: "Revisión técnica", icon: ClipboardCheck },
  { id: "coverage", label: "Cobertura Wi-Fi", icon: Wifi },
  { id: "budget", label: "Presupuesto", icon: Coins },
  { id: "operations", label: "Mantenimiento", icon: Wrench },
  { id: "assistant", label: "Asistente", icon: Bot },
  { id: "docs", label: "Documentación", icon: FileText },
] as const;
const deviceLabels: Record<Device["type"], string> = {
  router: "Router",
  firewall: "Firewall",
  switch: "Switch",
  server: "Servidor",
  computer: "Ordenador",
  ap: "Punto de acceso",
  rack: "Rack",
  printer: "Impresora",
};
const providerDefaults: Record<
  Provider,
  { label: string; model: string; baseUrl: string }
> = {
  openai: {
    label: "OpenAI",
    model: "gpt-4.1-mini",
    baseUrl: "https://api.openai.com/v1",
  },
  anthropic: {
    label: "Anthropic",
    model: "claude-sonnet-4-5",
    baseUrl: "https://api.anthropic.com/v1",
  },
  gemini: {
    label: "Google Gemini",
    model: "gemini-2.5-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  compatible: {
    label: "API compatible / local",
    model: "local-model",
    baseUrl: "http://localhost:1234/v1",
  },
  "codex-cli": { label: "Codex CLI", model: "default", baseUrl: "" },
  "claude-cli": { label: "Claude CLI", model: "default", baseUrl: "" },
};
function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
function download(name: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function initialPlan(): Plan {
  try {
    const saved = localStorage.getItem("retech-project");
    if (saved) return validatePlan(JSON.parse(saved));
  } catch {
    /* invalid saved data is discarded */
  }
  return createPlan(sampleBrief, createLocalDesign(sampleBrief), "local");
}
function IconButton({
  children,
  label,
  onClick,
  active,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      className={`icon-button ${active ? "active" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const dialog = panel.current!;
    dialog.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key === "Tab") {
        const list = [
          ...dialog.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]",
          ),
        ].filter((el) => el.offsetParent !== null);
        const first = list[0],
          last = list[list.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === dialog)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      previous?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <div
        ref={panel}
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="modal-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton label="Cerrar" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

function SettingsModal({
  current,
  onClose,
  onSaved,
}: {
  current: SettingsStatus | null;
  onClose: () => void;
  onSaved: (settings: SettingsStatus | null) => void;
}) {
  const [settings, setSettings] = useState<AISettings>({
    provider: current?.provider ?? "openai",
    model: current?.model ?? providerDefaults.openai.model,
    baseUrl: current?.baseUrl ?? providerDefaults.openai.baseUrl,
    apiKey: "",
    remember: current?.remembered ?? false,
    cliPath: current?.cliPath ?? "",
  });
  const cli =
    settings.provider === "codex-cli" || settings.provider === "claude-cli";
  const testRunning = useRef(false);
  useEffect(
    () => () => {
      if (testRunning.current) void window.retech?.cancelGeneration();
    },
    [],
  );
  const [working, setWorking] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState("");
  const [failed, setFailed] = useState(false);
  async function run(action: "save" | "test") {
    setWorking(action);
    testRunning.current = action === "test";
    setResult("");
    setFailed(false);
    try {
      if (!window.retech)
        throw new Error(
          "Abre la aplicación de escritorio para conectar tu IA. La vista del navegador solo permite explorar proyectos.",
        );
      if (action === "test") {
        const r = await window.retech.testConnection(settings);
        setResult(r.message);
        setFailed(!r.ok);
      } else {
        const saved = await window.retech.saveSettings(settings);
        onSaved(saved);
      }
    } catch (e) {
      setFailed(true);
      setResult(errorText(e));
    } finally {
      testRunning.current = false;
      setWorking(null);
    }
  }
  return (
    <Modal
      title={current ? "Tu conexión de IA" : "Tu IA. Tu espacio de trabajo."}
      subtitle="Conecta tu API, una IA local o tu sesión de Codex/Claude CLI."
      onClose={onClose}
    >
      <div className="provider-options">
        {(Object.keys(providerDefaults) as Provider[]).map((p) => (
          <button
            key={p}
            className={`provider ${settings.provider === p ? "selected" : ""}`}
            onClick={() => {
              setSettings({
                ...settings,
                provider: p,
                ...providerDefaults[p],
                apiKey: "",
                cliPath: "",
              });
              setResult("");
            }}
          >
            <span aria-hidden="true">
              {p === "openai"
                ? "◉"
                : p === "anthropic"
                  ? "A"
                  : p === "gemini"
                    ? "✦"
                    : "⌘"}
            </span>
            {providerDefaults[p].label}
            {settings.provider === p && <Check size={15} />}
          </button>
        ))}
      </div>
      {cli && <CLIConnection settings={settings} onChange={setSettings} />}
      <label className="field">
        Modelo
        <input
          value={settings.model}
          onChange={(e) => setSettings({ ...settings, model: e.target.value })}
          placeholder="Identificador del modelo"
        />
      </label>
      {!cli && (
        <>
          <label className="field">
            URL base de la API
            <input
              value={settings.baseUrl}
              readOnly={settings.provider !== "compatible"}
              onChange={(e) =>
                setSettings({ ...settings, baseUrl: e.target.value })
              }
            />
          </label>
          <label className="field">
            Clave API{" "}
            <span className="muted">
              {current?.hasKey && current.provider === settings.provider
                ? "(vacío conserva la guardada)"
                : "(opcional en un servidor local)"}
            </span>
            <input
              type="password"
              autoComplete="off"
              value={settings.apiKey}
              onChange={(e) =>
                setSettings({ ...settings, apiKey: e.target.value })
              }
              placeholder="Introduce tu clave API"
            />
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.remember}
              onChange={(e) =>
                setSettings({ ...settings, remember: e.target.checked })
              }
            />{" "}
            Recordar conexión en este equipo
          </label>
        </>
      )}
      <div className="notice">
        <ShieldCheck size={19} />
        <p>
          {cli ? (
            "La CLI utiliza su autenticación oficial y puede enviar los requisitos y planos a su proveedor. Su uso depende de tu sesión y del cupo o facturación de esa cuenta."
          ) : (
            <>
              La clave se usa desde la app de escritorio y no se incluye en los
              proyectos. Si eliges recordarla, se cifra con la protección del
              sistema. Tu descripción se envía al proveedor seleccionado; su uso
              puede tener coste.
            </>
          )}
        </p>
      </div>
      {result && (
        <p role="status" className={`feedback ${failed ? "error" : "success"}`}>
          {result}
        </p>
      )}
      <div className="modal-actions">
        <button
          className="button secondary"
          disabled={!!working}
          onClick={() => run("test")}
        >
          {working === "test" ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Zap size={16} />
          )}
          Probar conexión
        </button>
        {working === "test" && (
          <button
            className="button secondary"
            onClick={() => void window.retech?.cancelGeneration()}
          >
            Cancelar consulta
          </button>
        )}
        <button
          className="button primary"
          disabled={
            !!working ||
            !settings.model.trim() ||
            (!cli && !settings.baseUrl.trim())
          }
          onClick={() => run("save")}
        >
          {working === "save" ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <KeyRound size={16} />
          )}
          Guardar conexión
        </button>
      </div>
      {current && (
        <button
          className="text-button danger forget"
          onClick={async () => {
            try {
              await window.retech?.clearSettings();
              onSaved(null);
            } catch (e) {
              setFailed(true);
              setResult(errorText(e));
            }
          }}
        >
          Eliminar conexión guardada
        </button>
      )}
    </Modal>
  );
}

function ProjectWizard({
  drafts,
  onDraftsChange,
  previousPlanCount,
  original,
  connected,
  onClose,
  onGenerate,
}: {
  original: Brief;
  connected: boolean;
  onClose: () => void;
  drafts: PlanDraft[];
  onDraftsChange: (drafts: PlanDraft[]) => void;
  previousPlanCount: number;
  onGenerate: (
    brief: Brief,
    ai: boolean,
    attachments: FloorPlanAttachment[],
  ) => void;
}) {
  const [brief, setBrief] = useState<Brief>(structuredClone(original));
  const [importBusy, setImportBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const update = <K extends keyof Brief>(key: K, value: Brief[K]) =>
    setBrief((p) => ({ ...p, [key]: value }));
  function submit(ai: boolean) {
    try {
      const validated = validateBrief(brief);
      setError("");
      const attachments = validatePlanAttachments(
        drafts.map((d) => d.attachment),
        validated.floors,
      );
      if (!ai && attachments.length)
        throw new Error(
          "Los planos necesitan un modelo de IA con visión. Retíralos para crear un diseño local.",
        );
      onGenerate(validated, ai, attachments);
    } catch (e) {
      setError(errorText(e));
    }
  }
  function next(e: FormEvent) {
    e.preventDefault();
    setStep(Math.min(2, step + 1));
  }
  return (
    <Modal
      title="Diseña tu próximo espacio"
      subtitle="Cuéntanos cómo es el edificio. Convertiremos sus necesidades en un plan de red."
      onClose={onClose}
      wide
    >
      <div className="steps">
        {["El edificio", "Personas y espacios", "La red"].map((label, i) => (
          <button
            key={label}
            className={step === i ? "current" : step > i ? "done" : ""}
            disabled={importBusy}
            onClick={() => setStep(i)}
          >
            <span>{step > i ? <Check size={13} /> : `0${i + 1}`}</span>
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={next}>
        {step === 0 && (
          <div className="wizard-step">
            <div className="type-options">
              {[
                { id: "office", label: "Oficinas", icon: Building2 },
                { id: "house", label: "Vivienda", icon: House },
                { id: "hospital", label: "Centro sanitario", icon: Plus },
                { id: "education", label: "Educación", icon: Monitor },
                { id: "industrial", label: "Industrial", icon: Box },
              ].map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={brief.kind === t.id ? "selected" : ""}
                  onClick={() => update("kind", t.id as Brief["kind"])}
                >
                  <t.icon size={21} />
                  {t.label}
                </button>
              ))}
            </div>
            <label className="field">
              Nombre del proyecto
              <input
                required
                maxLength={100}
                value={brief.name}
                onChange={(e) => update("name", e.target.value)}
              />
            </label>
            <label className="field">
              Describe el edificio y cómo quieres usarlo
              <textarea
                rows={4}
                required
                maxLength={6000}
                placeholder="Por ejemplo: oficina de dos plantas, recepción en la entrada, sala de servidores en planta baja y equipo de desarrollo arriba…"
                value={brief.description}
                onChange={(e) => update("description", e.target.value)}
              />
            </label>
            <div className="field-grid three">
              <label className="field">
                Plantas
                <select
                  aria-label="Plantas"
                  value={brief.floors}
                  onChange={(e) => {
                    const floors = Number(e.target.value);
                    setBrief({
                      ...brief,
                      floors,
                      departments: brief.departments.map((d) => ({
                        ...d,
                        floor: Math.min(d.floor, floors - 1),
                      })),
                    });
                  }}
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? "planta" : "plantas"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Ancho por planta (m)
                <input
                  type="number"
                  min={12}
                  max={80}
                  required
                  value={brief.width}
                  onChange={(e) => update("width", Number(e.target.value))}
                />
              </label>
              <label className="field">
                Fondo por planta (m)
                <input
                  type="number"
                  min={12}
                  max={80}
                  required
                  value={brief.depth}
                  onChange={(e) => update("depth", Number(e.target.value))}
                />
              </label>
            </div>
            <p className="help-text">
              Las medidas definen la superficie de cada planta. La IA
              distribuirá las habitaciones dentro de estos límites.
            </p>
            {previousPlanCount > 0 && !drafts.length && (
              <p className="feedback">
                El proyecto tiene referencias a {previousPlanCount} planos. Los
                originales disponibles se recuperan desde la biblioteca de este
                equipo. Vuelve a adjuntar los que falten para generar otra
                distribución basada en ellos.
              </p>
            )}
            <FloorPlanImporter
              drafts={drafts}
              floors={brief.floors}
              onChange={onDraftsChange}
              onBusy={setImportBusy}
            />
          </div>
        )}
        {step === 1 && (
          <div className="wizard-step">
            <div className="section-label">
              <div>
                <h3>Un espacio para cada equipo</h3>
                <p>
                  Indica equipos conectados por cable y su planta. En una
                  vivienda puedes usar estancias o zonas.
                </p>
              </div>
            </div>
            <div className="department-header">
              <span>Departamento / zona</span>
              <span>Ordenadores</span>
              <span>Planta</span>
              <span />
            </div>
            {brief.departments.map((department, i) => (
              <div className="department-row" key={i}>
                <input
                  aria-label={`Nombre departamento ${i + 1}`}
                  required
                  maxLength={60}
                  value={department.name}
                  onChange={(e) =>
                    update(
                      "departments",
                      brief.departments.map((d, j) =>
                        j === i ? { ...d, name: e.target.value } : d,
                      ),
                    )
                  }
                />
                <input
                  aria-label={`Equipos departamento ${i + 1}`}
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={department.hosts}
                  onChange={(e) =>
                    update(
                      "departments",
                      brief.departments.map((d, j) =>
                        j === i ? { ...d, hosts: Number(e.target.value) } : d,
                      ),
                    )
                  }
                />
                <select
                  aria-label={`Planta departamento ${i + 1}`}
                  value={department.floor}
                  onChange={(e) =>
                    update(
                      "departments",
                      brief.departments.map((d, j) =>
                        j === i ? { ...d, floor: Number(e.target.value) } : d,
                      ),
                    )
                  }
                >
                  {Array.from({ length: brief.floors }, (_, f) => (
                    <option value={f} key={f}>
                      {f === 0 ? "Planta baja" : `Planta ${f + 1}`}
                    </option>
                  ))}
                </select>
                <button
                  aria-label={`Eliminar departamento ${i + 1}`}
                  className="icon-button"
                  type="button"
                  disabled={brief.departments.length === 1}
                  onClick={() =>
                    update(
                      "departments",
                      brief.departments.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button
              className="text-button"
              type="button"
              disabled={brief.departments.length >= 12}
              onClick={() =>
                update("departments", [
                  ...brief.departments,
                  {
                    name: `Zona ${brief.departments.length + 1}`,
                    hosts: 4,
                    floor: 0,
                  },
                ])
              }
            >
              <Plus size={16} />
              Añadir departamento
            </button>
            <div className="summary-strip">
              <Monitor size={19} />
              <b>
                {brief.departments.reduce((s, d) => s + d.hosts, 0)} equipos
              </b>
              <span>
                en {brief.departments.length} zonas · hasta 200 equipos por
                proyecto
              </span>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="wizard-step">
            <div className="field-grid">
              <label className="field">
                Red IPv4 base
                <input
                  required
                  value={brief.baseNetwork}
                  onChange={(e) => update("baseNetwork", e.target.value)}
                  placeholder="10.20.0.0/16"
                />
              </label>
              <label className="field">
                Reserva de crecimiento (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={brief.growthPercent}
                  onChange={(e) =>
                    update("growthPercent", Number(e.target.value))
                  }
                />
              </label>
            </div>
            <label className="field">
              Conexión de internet prevista (Mbps)
              <input
                type="number"
                min={10}
                max={100000}
                required
                value={brief.internetMbps}
                onChange={(e) => update("internetMbps", Number(e.target.value))}
              />
            </label>
            <div className="field-grid">
              <label className="field">
                Servidores previstos
                <input
                  type="number"
                  min={0}
                  max={12}
                  required
                  value={brief.serverCount}
                  onChange={(e) =>
                    update("serverCount", Number(e.target.value))
                  }
                />
              </label>
              <label className="field">
                Puntos Wi-Fi por planta
                <input
                  type="number"
                  min={1}
                  max={4}
                  required
                  disabled={!brief.wifi}
                  value={brief.accessPointsPerFloor}
                  onChange={(e) =>
                    update("accessPointsPerFloor", Number(e.target.value))
                  }
                />
              </label>
            </div>
            <div className="feature-options">
              {(
                [
                  {
                    key: "wifi",
                    title: "Wi-Fi en cada planta",
                    text: "Puntos de acceso y segmentación inalámbrica",
                    icon: Wifi,
                  },
                  {
                    key: "poe",
                    title: "Alimentación PoE",
                    text: "Planificar switches con alimentación para AP",
                    icon: Zap,
                  },
                  {
                    key: "redundancy",
                    title: "Redundancia de distribución",
                    text: "Doble enlace y prevención de bucles",
                    icon: ShieldCheck,
                  },
                ] as const
              ).map((f) => (
                <label
                  className={`feature ${brief[f.key] ? "selected" : ""}`}
                  key={f.key}
                >
                  <f.icon size={20} />
                  <span>
                    <b>{f.title}</b>
                    <small>{f.text}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={brief[f.key]}
                    onChange={(e) => update(f.key, e.target.checked)}
                  />
                </label>
              ))}
            </div>
            <label className="field">
              Requisitos adicionales
              <textarea
                rows={2}
                maxLength={3000}
                value={brief.notes}
                onChange={(e) => update("notes", e.target.value)}
                placeholder="Servicios, acceso remoto, restricciones de seguridad, equipos existentes…"
              />
            </label>
            <p className="help-text">
              La IA interpreta la descripción. Las IP, VLAN y conexiones se
              calculan y validan por código. El diseño necesita revisión técnica
              antes de instalarse.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="feedback error">
            {error}
          </p>
        )}
        <div className="modal-actions wizard-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => (step ? setStep(step - 1) : onClose())}
          >
            <ArrowLeft size={16} />
            {step ? "Anterior" : "Cancelar"}
          </button>
          {step < 2 ? (
            <button
              type="submit"
              className="button primary"
              disabled={importBusy}
            >
              Continuar
              <ArrowRight size={16} />
            </button>
          ) : (
            <div className="action-group">
              <button
                type="button"
                className="button secondary"
                disabled={importBusy || drafts.length > 0}
                title={
                  drafts.length
                    ? "La interpretación de planos requiere IA con visión"
                    : undefined
                }
                onClick={() => submit(false)}
              >
                Diseño local
              </button>
              <button
                type="button"
                className="button primary"
                disabled={!connected || importBusy}
                title={
                  !connected
                    ? "Conecta tu IA desde el botón de la barra superior"
                    : undefined
                }
                onClick={() => submit(true)}
              >
                <Sparkles size={16} />
                Generar con IA
              </button>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

export default function App() {
  const history = useProjectHistory(initialPlan);
  const plan = history.plan;
  const [recovering, setRecovering] = useState(() => {
    try {
      return Boolean(
        window.retech?.loadWorkspaceProject &&
        localStorage.getItem("retech-project-recovery"),
      );
    } catch {
      return false;
    }
  });
  const [showLibrary, setShowLibrary] = useState(false);
  const [showReferenceImport, setShowReferenceImport] = useState(false);
  const [referenceDrafts, setReferenceDrafts] = useState<PlanDraft[]>([]);
  const [referenceBusy, setReferenceBusy] = useState(false);
  const referenceDraftsRef = useRef(referenceDrafts);
  referenceDraftsRef.current = referenceDrafts;
  useEffect(
    () => () => {
      void disposePlanSources(referenceDraftsRef.current);
    },
    [],
  );
  const [editorFloor, setEditorFloor] = useState(0);
  const [background, setBackground] = useState<{
    data: string;
    mimeType: "image/png" | "image/jpeg";
  } | null>(null);
  const [autoState, setAutoState] = useState<"pending" | "saved" | "error">(
    "pending",
  );
  const [reportBusy, setReportBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("scene");
  const [remoteProfileId, setRemoteProfileId] = useState<string | null>(null);
  const [pendingRemoteAction, setPendingRemoteAction] =
    useState<AssistantAction | null>(null);
  useEffect(
    () =>
      window.retech?.remote?.onEvent((event) => {
        if (event.type === "alert")
          setNotice(
            `Mantenimiento: ${event.message}. Revisa la conexión del equipo.`,
          );
      }),
    [],
  );
  const [settings, setSettings] = useState<SettingsStatus | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [draftBrief, setDraftBrief] = useState<Brief | null>(null);
  const [floorPlanDrafts, setFloorPlanDrafts] = useState<PlanDraft[]>([]);
  const floorPlanDraftsRef = useRef(floorPlanDrafts);
  floorPlanDraftsRef.current = floorPlanDrafts;
  useEffect(
    () => () => {
      void disposePlanSources(floorPlanDraftsRef.current);
    },
    [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [floor, setFloor] = useState<number | null>(0);
  const [exploded, setExploded] = useState(false);
  const [view, setView] = useState<"isometric" | "top">("isometric");
  const [resetKey, setResetKey] = useState(0);
  const [layers, setLayers] = useState({
    architecture: true,
    devices: true,
    cables: true,
    traffic: true,
    labels: true,
  });
  const [query, setQuery] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("all");
  const [generating, setGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [generationPhase, setGenerationPhase] = useState("");
  const [toast, setToast] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [help, setHelp] = useState(false);
  const [docIndex, setDocIndex] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const captureRef = useRef<(() => string) | null>(null);
  const generationToken = useRef(0);
  useEffect(() => {
    let alive = true;
    if (window.retech)
      window.retech
        .getSettings()
        .then((s) => {
          if (alive) {
            setSettings(s);
            if (!s?.hasKey) setShowSettings(true);
          }
        })
        .catch((e) => {
          if (alive) setNotice(errorText(e));
        });
    else if (!localStorage.getItem("retech-welcome")) setShowSettings(true);
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!recovering) return;
    let active = true;
    const id = localStorage.getItem("retech-project-recovery");
    window
      .retech!.loadWorkspaceProject(id!)
      .then((saved) => {
        if (active) history.reset(validatePlan(saved));
      })
      .catch((error) => {
        if (active) {
          localStorage.removeItem("retech-project-recovery");
          setNotice(
            "No se pudo recuperar el proyecto grande. Revisa la biblioteca o abre una copia: " +
              errorText(error),
          );
        }
      })
      .finally(() => {
        if (active) setRecovering(false);
      });
    return () => {
      active = false;
    };
  }, [recovering, history.reset]);
  useEffect(() => {
    if (recovering) return;
    try {
      localStorage.setItem("retech-project", JSON.stringify(plan));
      localStorage.removeItem("retech-project-recovery");
    } catch {
      if (window.retech?.autosaveProject) {
        // Keep only a small native-library pointer when Chromium's cache is full.
        // Never restart from an obsolete, smaller cached copy of the project.
        localStorage.removeItem("retech-project");
        try {
          localStorage.setItem("retech-project-recovery", plan.id);
        } catch {
          /* Native library remains available. */
        }
      } else
        setNotice(
          "No se pudo guardar la recuperación automática. Guarda el proyecto en un archivo.",
        );
    }
  }, [plan, recovering]);
  useEffect(() => {
    if (recovering || !window.retech?.autosaveProject) return;
    let active = true;
    setAutoState("pending");
    const timer = setTimeout(
      () => {
        window
          .retech!.autosaveProject(plan)
          .then(() => {
            if (active) setAutoState("saved");
          })
          .catch((e) => {
            if (active) {
              setAutoState("error");
              setNotice("No se pudo guardar en la biblioteca: " + errorText(e));
            }
          });
      },
      localStorage.getItem("retech-project-recovery") ? 0 : 900,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [plan, recovering]);
  useEffect(() => {
    let active = true;
    setBackground(null);
    const reference = plan.floorPlanReferences?.find(
      (r) => r.floor === editorFloor,
    );
    if (reference?.assetId && window.retech?.loadFloorPlanAsset)
      window.retech
        .loadFloorPlanAsset(reference.assetId)
        .then((asset) => {
          if (active) setBackground(asset);
        })
        .catch((e) => {
          if (active) setNotice(errorText(e));
        });
    return () => {
      active = false;
    };
  }, [plan.floorPlanReferences, editorFloor]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(tag) ||
        showWizard ||
        showSettings ||
        showLibrary ||
        showReferenceImport ||
        generating
      )
        return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) history.redo();
          else history.undo();
        } else if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          history.redo();
        } else if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          void save();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [generating]);
  useEffect(() => {
    if (
      !showWizard ||
      floorPlanDraftsRef.current.length ||
      !window.retech?.loadFloorPlanAsset
    )
      return;
    const references = plan.floorPlanReferences?.filter((r) => r.assetId) ?? [];
    if (!references.length) return;
    let active = true;
    Promise.all(
      references.map(async (ref) => {
        const image = await window.retech!.loadFloorPlanAsset(ref.assetId!);
        if (!image) return null;
        const attachment: FloorPlanAttachment = { ...ref, ...image };
        return {
          attachment,
          source: { id: ref.id, name: ref.name, image: attachment },
          pageCount: 1,
        } satisfies PlanDraft;
      }),
    )
      .then((items) => {
        if (!active) return;
        const restored = items.filter((item) => item !== null);
        setFloorPlanDrafts((previous) => {
          const used = new Set(previous.map((d) => d.attachment.floor));
          return [
            ...previous,
            ...restored.filter((d) => !used.has(d.attachment.floor)),
          ];
        });
        if (restored.length < references.length)
          setNotice(
            "Algunos planos originales no están disponibles en este equipo. Vuelve a adjuntarlos para utilizarlos en la generación.",
          );
      })
      .catch((e) => {
        if (active) setNotice(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [showWizard, plan.id]);
  const selected = plan.devices.find((d) => d.id === selectedId);
  const room = plan.design.rooms.find((r) => r.id === selected?.roomId);
  const connections = plan.links.filter(
    (l) => l.from === selectedId || l.to === selectedId,
  );
  const computers = plan.devices.filter((d) => d.type === "computer").length;
  const switches = plan.devices.filter((d) => d.type === "switch").length;
  const visibleDevices = plan.devices.filter(
    (d) =>
      (floor === null || d.floor === floor) &&
      (deviceFilter === "all" || d.type === deviceFilter) &&
      `${d.label} ${d.ip ?? ""} ${d.vlan ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const exports = useMemo(
    () => (tab === "docs" ? buildExportFiles(plan) : []),
    [plan, tab],
  );
  function replacePlan(next: Plan) {
    setRemoteProfileId(null);
    setPendingRemoteAction(null);
    if (window.retech?.autosaveProject)
      void window.retech
        .autosaveProject(plan)
        .catch((e) => setNotice(errorText(e)));
    history.reset(next);
    setDraftBrief(null);
    void disposePlanSources(floorPlanDraftsRef.current);
    setFloorPlanDrafts([]);
    setEditorFloor(0);
    setSelectedId(null);
    setFloor(0);
    setResetKey((v) => v + 1);
    setTab("scene");
    setDocIndex(0);
  }
  async function generate(
    brief: Brief,
    ai: boolean,
    attachments: FloorPlanAttachment[],
  ) {
    const token = ++generationToken.current;
    setDraftBrief(brief);
    setShowWizard(false);
    setGenerating(true);
    setElapsed(0);
    setGenerationPhase("");
    setNotice("");
    try {
      let design = ai
        ? await window.retech!.generate(brief, undefined, attachments)
        : createLocalDesign(brief);
      if (token !== generationToken.current) return;
      let next: Plan;
      try {
        next = createPlan(
          brief,
          validateDesign(design, brief),
          ai ? "ai" : "local",
        );
      } catch (validationError) {
        if (!ai) throw validationError;
        setGenerationPhase(
          "La distribución necesita un ajuste. La IA está corrigiendo la geometría…",
        );
        design = await window.retech!.generate(
          brief,
          {
            design,
            feedback: errorText(validationError),
          },
          attachments,
        );
        if (token !== generationToken.current) return;
        next = createPlan(brief, validateDesign(design, brief), "ai");
      }
      if (attachments.length) {
        next.floorPlanReferences = validateFloorPlanReferences(
          attachments,
          brief,
        );
        if (window.retech?.storeFloorPlans) {
          try {
            next.floorPlanReferences =
              await window.retech.storeFloorPlans(attachments);
          } catch (e) {
            setNotice(
              "El diseño se conserva, pero los originales no se guardaron en la biblioteca: " +
                errorText(e),
            );
          }
        }
      }
      if (token !== generationToken.current) return;
      replacePlan(next);
      setToast(
        ai
          ? "Diseño de IA validado. Tu proyecto está listo."
          : "Diseño local creado. No se ha utilizado IA.",
      );
    } catch (e) {
      if (token === generationToken.current) {
        setNotice(errorText(e));
        setShowWizard(true);
      }
    } finally {
      if (token === generationToken.current) setGenerating(false);
    }
  }
  async function save() {
    try {
      if (window.retech) {
        if (await window.retech.saveProject(plan))
          setToast("Proyecto guardado");
      } else {
        download(
          `${plan.brief.name}.retech.json`,
          JSON.stringify(plan, null, 2),
        );
        setToast("Proyecto descargado");
      }
    } catch (e) {
      setNotice(errorText(e));
    }
  }
  async function open() {
    try {
      if (window.retech) {
        const loaded = await window.retech.openProject();
        if (loaded) {
          replacePlan(validatePlan(loaded));
          setToast("Proyecto abierto");
        }
      } else fileInput.current?.click();
    } catch (e) {
      setNotice(errorText(e));
    }
  }
  async function exportAll() {
    setExporting(true);
    try {
      if (window.retech) {
        const location = await window.retech.exportBundle(
          buildExportFiles(plan),
        );
        if (location) setToast(`Paquete exportado: ${location}`);
      } else {
        setTab("docs");
        setToast(
          "Abre la app de escritorio para exportar la carpeta completa. Aquí puedes descargar cada archivo.",
        );
      }
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setExporting(false);
    }
  }
  function commitChange(next: Plan, label = "Editar proyecto") {
    history.commit(next, label);
  }
  async function exportReport() {
    setReportBusy(true);
    try {
      const html = buildReportHtml(plan);
      if (window.retech?.exportReport) {
        if (await window.retech.exportReport(html, plan.brief.name))
          setToast("Informe PDF guardado");
      } else {
        download("informe-retech.html", html, "text/html");
        setToast(
          "Vista imprimible descargada. El PDF nativo está en la app de escritorio.",
        );
      }
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setReportBusy(false);
    }
  }
  async function saveReferences() {
    setReferenceBusy(true);
    try {
      const attachments = validatePlanAttachments(
        referenceDrafts.map((d) => d.attachment),
        plan.brief.floors,
      );
      if (!attachments.length) throw new Error("Adjunta al menos un plano.");
      if (!window.retech?.storeFloorPlans)
        throw new Error(
          "Abre la app de escritorio para conservar los planos en tu biblioteca local.",
        );
      const references = await window.retech.storeFloorPlans(attachments);
      const replaced = new Set(references.map((r) => r.floor));
      history.commit(
        {
          ...plan,
          floorPlanReferences: [
            ...(plan.floorPlanReferences ?? []).filter(
              (r) => !replaced.has(r.floor),
            ),
            ...references,
          ],
        },
        "Vincular planos de referencia",
      );
      setShowReferenceImport(false);
      void disposePlanSources(referenceDraftsRef.current);
      setReferenceDrafts([]);
      setToast("Planos vinculados al editor");
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setReferenceBusy(false);
    }
  }
  function locate(deviceId?: string, linkId?: string, floorId?: number) {
    const link = plan.links.find((l) => l.id === linkId);
    const device = plan.devices.find((d) => d.id === (deviceId ?? link?.to));
    setSelectedId(device?.id ?? null);
    setEditorFloor(floorId ?? device?.floor ?? 0);
    setTab("editor");
  }
  if (recovering)
    return (
      <div className="modal-backdrop generation-overlay" role="status">
        <div className="generation-card">
          <LoaderCircle className="spin" size={30} />
          <h2>Recuperando tu proyecto…</h2>
          <p>Cargando el estado guardado en la biblioteca local.</p>
        </div>
      </div>
    );
  return (
    <div className="app-shell">
      <aside className="rail">
        <div className="brand-mark" title="ReTech.IA">
          <Network size={25} strokeWidth={2.4} />
        </div>
        <div className="rail-nav">
          <IconButton
            label="Espacio de trabajo"
            active={tab === "scene"}
            onClick={() => setTab("scene")}
          >
            <Box size={21} />
          </IconButton>
          <IconButton
            label="Nuevo proyecto"
            onClick={() => setShowWizard(true)}
          >
            <Plus size={21} />
          </IconButton>
          <IconButton
            label="Biblioteca de proyectos"
            onClick={() => setShowLibrary(true)}
          >
            <Library size={21} />
          </IconButton>
          <IconButton label="Abrir proyecto" onClick={open}>
            <FolderOpen size={21} />
          </IconButton>
          <IconButton
            label="Documentación"
            active={tab === "docs"}
            onClick={() => setTab("docs")}
          >
            <FileText size={21} />
          </IconButton>
        </div>
        <div className="rail-bottom">
          <IconButton label="Ayuda" onClick={() => setHelp(true)}>
            <CircleHelp size={20} />
          </IconButton>
          <IconButton
            label="Configuración IA"
            onClick={() => setShowSettings(true)}
          >
            <Settings2 size={20} />
          </IconButton>
          <div className="avatar">AB</div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="wordmark">
            retech<span>.ia</span>
            <small>NETWORK STUDIO</small>
          </div>
          <div className="breadcrumb">
            Espacio de trabajo
            <ChevronRight size={13} />
            <b>{plan.brief.name}</b>
          </div>
          <div className="top-actions">
            <span className="local-badge">
              <span />
              Guardado local
            </span>
            <button
              className={`button connection ${settings?.hasKey ? "connected" : ""}`}
              onClick={() => setShowSettings(true)}
            >
              <KeyRound size={15} />
              {settings?.hasKey
                ? providerDefaults[settings.provider].label
                : "Conectar mi IA"}
              <span className="connection-dot" />
            </button>
          </div>
        </header>
        <section className="project-header">
          <div>
            <div className="eyebrow">
              <span>PROYECTO DE INFRAESTRUCTURA</span>
              <span className={`source-badge ${plan.source}`}>
                {plan.source === "ai" ? "Generado con IA" : "Diseño local"}
              </span>
            </div>
            <h1>{plan.brief.name}</h1>
            <p>
              {plan.brief.floors} plantas <span>·</span>{" "}
              {plan.brief.width * plan.brief.depth * plan.brief.floors} m²{" "}
              <span>·</span> {plan.brief.departments.length} departamentos{" "}
              <span>·</span> IPv4 / VLSM
            </p>
          </div>
          <div className="project-actions">
            <div className="history-buttons">
              <button
                className="icon-button"
                aria-label="Deshacer"
                title="Deshacer · Ctrl+Z"
                disabled={!history.canUndo}
                onClick={history.undo}
              >
                <Undo2 size={17} />
              </button>
              <button
                className="icon-button"
                aria-label="Rehacer"
                title="Rehacer · Ctrl+Y"
                disabled={!history.canRedo}
                onClick={history.redo}
              >
                <Redo2 size={17} />
              </button>
            </div>
            <button
              className="button secondary"
              disabled={reportBusy}
              onClick={exportReport}
            >
              {reportBusy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <FileDown size={16} />
              )}
              Informe PDF
            </button>
            <button className="button secondary" onClick={save}>
              <Save size={16} />
              Guardar
            </button>
            <button
              className="button secondary"
              onClick={() => setShowWizard(true)}
            >
              <Sparkles size={16} />
              Nuevo diseño
            </button>
            <button
              className="button primary"
              onClick={exportAll}
              disabled={exporting}
            >
              {exporting ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <ArrowDownToLine size={16} />
              )}
              Exportar proyecto
            </button>
          </div>
        </section>
        <div className="workspace-tabs">
          <div role="tablist" aria-label="Vistas del proyecto">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={tab === t.id ? "selected" : ""}
                onClick={() => setTab(t.id)}
              >
                <t.icon size={16} />
                {t.label}
                {t.id === "inventory" && <span>{plan.devices.length}</span>}
              </button>
            ))}
          </div>
          <label className="workspace-view-select">
            <span>Ir a vista</span>
            <select
              aria-label="Seleccionar vista del proyecto"
              value={tab}
              onChange={(event) => setTab(event.target.value as Tab)}
            >
              {tabs.map((view) => (
                <option key={view.id} value={view.id}>
                  {view.label}
                </option>
              ))}
            </select>
          </label>
          <span className="autosave">
            <CheckCircle2 size={13} />{" "}
            {window.retech?.autosaveProject
              ? autoState === "saved"
                ? "Guardado en biblioteca"
                : autoState === "error"
                  ? "Guardado pendiente"
                  : "Guardando…"
              : "Recuperación automática"}
          </span>
        </div>
        {notice && (
          <div className="error-banner" role="alert">
            <span>{notice}</span>
            <button aria-label="Cerrar aviso" onClick={() => setNotice("")}>
              <X size={16} />
            </button>
          </div>
        )}
        <main className={`workspace ${tab}`}>
          {tab === "scene" && (
            <>
              <aside className="layers-panel">
                <div className="panel-title">
                  <Layers3 size={17} />
                  <h2>Explorador</h2>
                  <span className="pill">3D</span>
                </div>
                <div className="panel-section">
                  <span className="section-caption">EDIFICIO</span>
                  <button
                    className={`building-row ${floor === null ? "active" : ""}`}
                    onClick={() => setFloor(null)}
                  >
                    <Building2 size={17} />
                    <span>Edificio completo</span>
                    <ChevronDown size={14} />
                  </button>
                  <div className="floor-list">
                    {Array.from({ length: plan.brief.floors }, (_, i) => (
                      <button
                        key={i}
                        className={floor === i ? "selected" : ""}
                        onClick={() => setFloor(floor === i ? null : i)}
                      >
                        <span className="floor-number">
                          {String(i).padStart(2, "0")}
                        </span>
                        {i === 0 ? "Planta baja" : `Planta ${i + 1}`}
                        <span className="floor-device-count">
                          {
                            plan.devices.filter(
                              (d) => d.floor === i && d.type === "computer",
                            ).length
                          }
                          <Monitor size={11} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="panel-section">
                  <span className="section-caption">CAPAS VISIBLES</span>
                  {(
                    [
                      {
                        id: "architecture",
                        label: "Arquitectura",
                        icon: Building2,
                        color: "#8392aa",
                      },
                      {
                        id: "devices",
                        label: "Equipamiento",
                        icon: Monitor,
                        color: "#4263eb",
                      },
                      {
                        id: "cables",
                        label: "Cableado de red",
                        icon: Cable,
                        color: "#05a3bd",
                      },
                      {
                        id: "traffic",
                        label: "Flujo de datos",
                        icon: Activity,
                        color: "#e8a139",
                      },
                      {
                        id: "labels",
                        label: "Etiquetas",
                        icon: FileText,
                        color: "#8896ac",
                      },
                    ] as const
                  ).map((l) => (
                    <label key={l.id} className="layer-row">
                      <l.icon size={16} style={{ color: l.color }} />
                      <span>{l.label}</span>
                      <input
                        type="checkbox"
                        checked={layers[l.id]}
                        onChange={(e) =>
                          setLayers({ ...layers, [l.id]: e.target.checked })
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="panel-section">
                  <span className="section-caption">VISUALIZACIÓN</span>
                  <label className="layer-row">
                    <Layers3 size={16} />
                    <span>Separar plantas</span>
                    <input
                      type="checkbox"
                      checked={exploded}
                      onChange={(e) => setExploded(e.target.checked)}
                    />
                  </label>
                  <p className="small-note">
                    Selecciona un equipo para explorar sus conexiones.
                  </p>
                </div>
                <div className="design-note">
                  <div>
                    <Sparkles size={15} />
                    <b>De la idea al espacio</b>
                  </div>
                  <p>{plan.design.summary}</p>
                  <button
                    className="text-button"
                    onClick={() => setShowWizard(true)}
                  >
                    Editar requisitos
                    <ArrowRight size={13} />
                  </button>
                </div>
              </aside>
              <section
                className="scene-panel"
                aria-label="Visor interactivo del edificio"
              >
                <div className="scene-toolbar">
                  <div className="segmented">
                    <button
                      className={view === "isometric" ? "selected" : ""}
                      onClick={() => setView("isometric")}
                    >
                      <Box size={14} />
                      Isométrica
                    </button>
                    <button
                      className={view === "top" ? "selected" : ""}
                      onClick={() => setView("top")}
                    >
                      <Square size={14} />
                      Planta
                    </button>
                  </div>
                  <div className="scene-status">
                    <span />
                    {layers.traffic
                      ? "Simulación de tráfico"
                      : "Vista de infraestructura"}
                  </div>
                </div>
                <BuildingScene
                  plan={plan}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  layers={layers}
                  floor={floor}
                  exploded={exploded}
                  view={view}
                  resetKey={resetKey}
                  captureRef={captureRef}
                />
                <div className="scene-controls">
                  <IconButton
                    label="Restablecer cámara"
                    onClick={() => setResetKey((v) => v + 1)}
                  >
                    <RotateCcw size={17} />
                  </IconButton>
                  <IconButton
                    label="Guardar imagen del visor"
                    onClick={() => {
                      const image = captureRef.current?.();
                      if (image) {
                        const a = document.createElement("a");
                        a.href = image;
                        a.download = "retech-vista-3d.png";
                        a.click();
                      } else
                        setToast("Espera a que termine de cargar el visor.");
                    }}
                  >
                    <ArrowDownToLine size={17} />
                  </IconButton>
                </div>
                <div className="scene-footer">
                  <span>
                    <span className="legend-line" />
                    Cat 6
                  </span>
                  <span>
                    <span className="legend-line fiber" />
                    Fibra óptica
                  </span>
                  <span className="scene-hint">
                    Arrastra para orbitar · Rueda para zoom · Botón derecho para
                    mover
                  </span>
                </div>
                <div className="compass">
                  <span>N</span>
                  <i />
                  <b>Z</b>
                </div>
              </section>
              <aside className="inspector">
                <div className="panel-title">
                  <Activity size={17} />
                  <h2>{selected ? "Detalle del equipo" : "Vista general"}</h2>
                  {selected && (
                    <button
                      className="mini-close"
                      aria-label="Deseleccionar equipo"
                      onClick={() => setSelectedId(null)}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
                {selected ? (
                  <>
                    <div className="selected-device">
                      <div className="device-icon">
                        <Cpu size={27} />
                      </div>
                      <span className="section-caption">
                        {deviceLabels[selected.type]}
                      </span>
                      <h3>{selected.label}</h3>
                      <span className="success-dot">Planificado</span>
                    </div>
                    <dl className="device-details">
                      <div>
                        <dt>Ubicación</dt>
                        <dd>{room?.name ?? "Distribución"}</dd>
                      </div>
                      <div>
                        <dt>Planta</dt>
                        <dd>{selected.floor + 1}</dd>
                      </div>
                      <div>
                        <dt>Dirección IP</dt>
                        <dd>
                          <code>{selected.ip ?? "Sin interfaz IP"}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>VLAN</dt>
                        <dd>{selected.vlan ?? "—"}</dd>
                      </div>
                      {selected.ports && (
                        <div>
                          <dt>Puertos</dt>
                          <dd>{selected.ports}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Coordenadas</dt>
                        <dd>
                          {selected.x.toFixed(1)}, {selected.z.toFixed(1)} m
                        </dd>
                      </div>
                    </dl>
                    <div className="panel-section">
                      <button
                        className="button secondary"
                        onClick={() => setTab("operations")}
                      >
                        <Wrench size={15} />
                        Mantenimiento del equipo
                      </button>
                    </div>
                    <div className="panel-section">
                      <span className="section-caption">
                        CONEXIONES · {connections.length}
                      </span>
                      {connections.map((c) => {
                        const other = plan.devices.find(
                          (d) =>
                            d.id === (c.from === selected.id ? c.to : c.from),
                        );
                        return (
                          <button
                            className="connection-row"
                            key={c.id}
                            onClick={() => {
                              if (other) {
                                setSelectedId(other.id);
                                if (floor !== null && floor !== other.floor)
                                  setFloor(null);
                              }
                            }}
                          >
                            <Cable size={15} />
                            <span>
                              {other?.label}
                              <small>
                                {c.medium === "fiber"
                                  ? "Fibra óptica"
                                  : "Cat 6"}{" "}
                                · {c.length.toFixed(1)} m aprox.
                              </small>
                            </span>
                            <ChevronRight size={13} />
                          </button>
                        );
                      })}
                      {!connections.length && (
                        <p className="small-note">
                          Elemento físico sin enlace de datos.
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="health-card">
                      <div className="health-icon">
                        <Check size={22} />
                      </div>
                      <div>
                        <b>Plan de red calculado</b>
                        <span>
                          {plan.subnets.length} segmentos independientes
                        </span>
                      </div>
                    </div>
                    <div className="stats-grid">
                      <div>
                        <Monitor size={17} />
                        <strong>{computers}</strong>
                        <span>Ordenadores</span>
                      </div>
                      <div>
                        <Network size={17} />
                        <strong>{switches}</strong>
                        <span>Switches</span>
                      </div>
                      <div>
                        <Server size={17} />
                        <strong>
                          {
                            plan.devices.filter((d) => d.type === "server")
                              .length
                          }
                        </strong>
                        <span>Servidores</span>
                      </div>
                      <div>
                        <Wifi size={17} />
                        <strong>
                          {plan.devices.filter((d) => d.type === "ap").length}
                        </strong>
                        <span>Puntos Wi-Fi</span>
                      </div>
                    </div>
                    <div className="panel-section">
                      <span className="section-caption">
                        TU INFRAESTRUCTURA
                      </span>
                      <div className="metric-row">
                        <span>Red base</span>
                        <code>{plan.brief.baseNetwork}</code>
                      </div>
                      <div className="metric-row">
                        <span>Crecimiento</span>
                        <b>+{plan.brief.growthPercent}%</b>
                      </div>
                      <div className="metric-row">
                        <span>Internet previsto</span>
                        <b>{plan.brief.internetMbps} Mbps</b>
                      </div>
                      <div className="metric-row">
                        <span>Cableado estimado</span>
                        <b>
                          {Math.ceil(
                            plan.links.reduce((s, l) => s + l.length, 0),
                          )}{" "}
                          m
                        </b>
                      </div>
                      <div className="metric-row">
                        <span>Redundancia</span>
                        <b>{plan.brief.redundancy ? "Sí" : "No"}</b>
                      </div>
                    </div>
                    <div className="panel-section">
                      <span className="section-caption">
                        ZONAS DEL PROYECTO
                      </span>
                      {plan.brief.departments.map((d, i) => (
                        <div className="zone-row" key={d.name}>
                          <span
                            style={{
                              background: [
                                "#5075e8",
                                "#29b6b1",
                                "#a48ae5",
                                "#f2b45c",
                              ][i % 4],
                            }}
                          />
                          <b>{d.name}</b>
                          <small>{d.hosts} equipos</small>
                        </div>
                      ))}
                    </div>
                    <div className="review-note">
                      <ShieldCheck size={17} />
                      <p>
                        Diseño preliminar. Revisa rutas, distancias y
                        configuraciones antes de la instalación.
                      </p>
                    </div>
                    <button
                      className="review-link text-button"
                      onClick={() => {
                        setDocIndex(0);
                        setTab("docs");
                      }}
                    >
                      Ver observaciones técnicas
                      <ArrowRight size={12} />
                    </button>
                  </>
                )}
              </aside>
            </>
          )}
          {tab === "editor" && (
            <section className="editor-workspace">
              <div className="editor-workspace-bar">
                <div>
                  <PencilRuler size={17} />
                  <b>Editor del edificio</b>
                  <span>
                    Coordenadas en metros · Cambios aplicados al 3D y a la
                    documentación
                  </span>
                </div>
                <button
                  className="button secondary"
                  onClick={() => setShowReferenceImport(true)}
                >
                  <FileText size={14} />
                  Vincular plano
                </button>
                <label>
                  Planta
                  <select
                    id="editor-floor"
                    aria-label="Planta del editor"
                    value={editorFloor}
                    onChange={(e) => setEditorFloor(Number(e.target.value))}
                  >
                    {Array.from({ length: plan.brief.floors }, (_, i) => (
                      <option value={i} key={i}>
                        {i === 0 ? "Planta baja" : `Planta ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <FloorEditor
                plan={plan}
                floor={editorFloor}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onChange={commitChange}
                onError={setNotice}
                background={background}
              />
            </section>
          )}
          {tab === "coverage" && (
            <section className="coverage-workspace">
              <div className="editor-workspace-bar">
                <div>
                  <Wifi size={17} />
                  <b>Cobertura Wi-Fi</b>
                  <span>Predicción documentada y mediciones importadas</span>
                </div>
                <label>
                  Planta
                  <select
                    aria-label="Planta de cobertura"
                    value={editorFloor}
                    onChange={(e) => setEditorFloor(Number(e.target.value))}
                  >
                    {Array.from({ length: plan.brief.floors }, (_, i) => (
                      <option value={i} key={i}>
                        {i === 0 ? "Planta baja" : `Planta ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <CoveragePanel
                plan={plan}
                floor={editorFloor}
                onChange={commitChange}
                onError={setNotice}
              />
            </section>
          )}
          {tab === "operations" && (
            <Suspense
              fallback={
                <div className="content-page">
                  <LoaderCircle className="spin" size={22} /> Abriendo
                  mantenimiento…
                </div>
              }
            >
              <OperationsPanel
                plan={plan}
                selectedDeviceId={selectedId}
                onError={setNotice}
                requestedAction={pendingRemoteAction}
                initialProfileId={remoteProfileId}
                onActionConsumed={() => setPendingRemoteAction(null)}
              />
            </Suspense>
          )}
          {tab === "assistant" && (
            <Suspense
              fallback={
                <div className="content-page">
                  <LoaderCircle className="spin" size={22} /> Abriendo
                  asistente…
                </div>
              }
            >
              <AssistantPanel
                plan={plan}
                settings={settings}
                onConnect={() => setShowSettings(true)}
                onAction={(action) => {
                  if (action.kind === "inspect") setTab("engineering");
                  else {
                    setPendingRemoteAction(action);
                    setTab("operations");
                  }
                }}
              />
            </Suspense>
          )}
          {tab === "engineering" && (
            <EngineeringPanel
              plan={plan}
              onChange={commitChange}
              onLocate={locate}
            />
          )}
          {tab === "budget" && (
            <BudgetPanel
              plan={plan}
              onChange={commitChange}
              onReport={exportReport}
            />
          )}
          {tab === "network" && (
            <section className="content-page">
              <div className="content-heading">
                <div>
                  <span className="section-caption">
                    SEGMENTACIÓN Y DIRECCIONAMIENTO
                  </span>
                  <h2>Una red ordenada desde el principio.</h2>
                  <p>
                    Subredes VLSM con reserva de crecimiento y gateways
                    asignados.
                  </p>
                </div>
                <span className="tag">
                  <ShieldCheck size={15} />
                  {plan.subnets.length} VLAN
                </span>
              </div>
              <div className="network-summary">
                <div>
                  <span>Red de origen</span>
                  <b>{plan.brief.baseNetwork}</b>
                </div>
                <div>
                  <span>Reserva de capacidad</span>
                  <b>{plan.brief.growthPercent}%</b>
                </div>
                <div>
                  <span>Conexiones físicas</span>
                  <b>{plan.links.length}</b>
                </div>
                <div>
                  <span>Medio de distribución</span>
                  <b>Fibra óptica</b>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Departamento</th>
                      <th>VLAN</th>
                      <th>Subred</th>
                      <th>Gateway</th>
                      <th>Rango utilizable</th>
                      <th>Capacidad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.subnets.map((s) => (
                      <tr key={s.vlan}>
                        <td>
                          <b>{s.department}</b>
                          <small>
                            {s.floor >= 0
                              ? `Planta ${s.floor + 1}`
                              : "Infraestructura"}
                          </small>
                        </td>
                        <td>
                          <span className="vlan-chip">{s.vlan}</span>
                        </td>
                        <td>
                          <code>
                            {s.networkAddress}/{s.cidr}
                          </code>
                        </td>
                        <td>
                          <code>{s.gateway}</code>
                        </td>
                        <td>
                          <code>
                            {s.firstUsableIp} — {s.lastUsableIp}
                          </code>
                        </td>
                        <td>{s.usableHosts} hosts</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="info-grid">
                <article>
                  <div className="info-symbol">
                    <Layers3 size={22} />
                  </div>
                  <h3>Separación lógica</h3>
                  <p>
                    Gestión, servidores y departamentos disponen de segmentos
                    propios. Las plantillas del router definen el enrutamiento y
                    las políticas de acceso.
                  </p>
                </article>
                <article>
                  <div className="info-symbol">
                    <Cable size={22} />
                  </div>
                  <h3>Conexiones trazables</h3>
                  <p>
                    El inventario vincula cada equipo con su puerto, cable y
                    planta. Selecciona un equipo en el visor para seguir el
                    camino de conexión.
                  </p>
                </article>
                <article>
                  <div className="info-symbol">
                    <FileCode2 size={22} />
                  </div>
                  <h3>Configuración reproducible</h3>
                  <p>
                    Exporta direcciones, servicios y plantillas. Las
                    credenciales, el hardware y la interfaz WAN deben adaptarse
                    durante la puesta en marcha.
                  </p>
                </article>
              </div>
            </section>
          )}
          {tab === "inventory" && (
            <section className="content-page">
              <div className="content-heading">
                <div>
                  <span className="section-caption">
                    INVENTARIO DEL PROYECTO
                  </span>
                  <h2>Cada equipo tiene su lugar.</h2>
                  <p>
                    Ubicación, direccionamiento y conexiones en una sola vista.
                  </p>
                </div>
                <span className="tag">{visibleDevices.length} equipos</span>
              </div>
              <CataloguePanel
                plan={plan}
                onChange={commitChange}
                onError={setNotice}
              />
              <DiscoveryPanel
                plan={plan}
                onChange={commitChange}
                onError={setNotice}
                onOpenConnection={(id) => {
                  setRemoteProfileId(id);
                  setTab("operations");
                }}
              />
              <div className="filter-bar">
                <label className="search-input">
                  <Search size={17} />
                  <input
                    aria-label="Buscar equipo"
                    placeholder="Buscar equipo, IP o VLAN…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Tipo de equipo"
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                >
                  <option value="all">Todos los equipos</option>
                  {Object.entries(deviceLabels).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar planta"
                  value={floor ?? "all"}
                  onChange={(e) =>
                    setFloor(
                      e.target.value === "all" ? null : Number(e.target.value),
                    )
                  }
                >
                  <option value="all">Todas las plantas</option>
                  {Array.from({ length: plan.brief.floors }, (_, i) => (
                    <option key={i} value={i}>
                      Planta {i + 1}
                    </option>
                  ))}
                </select>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Equipo</th>
                      <th>Tipo</th>
                      <th>Ubicación</th>
                      <th>IP</th>
                      <th>VLAN</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleDevices.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <b>{d.label}</b>
                          <small>{d.id}</small>
                        </td>
                        <td>{deviceLabels[d.type]}</td>
                        <td>
                          {
                            plan.design.rooms.find((r) => r.id === d.roomId)
                              ?.name
                          }
                          <small>Planta {d.floor + 1}</small>
                        </td>
                        <td>
                          <code>{d.ip ?? "—"}</code>
                        </td>
                        <td>{d.vlan ?? "—"}</td>
                        <td>
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelectedId(d.id);
                              setFloor(d.floor);
                              setTab("scene");
                            }}
                          >
                            Ver en 3D
                            <ArrowRight size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!visibleDevices.length && (
                  <div className="empty-state">
                    <Search size={30} />
                    <h3>No encontramos equipos</h3>
                    <p>Cambia la búsqueda o los filtros.</p>
                  </div>
                )}
              </div>
            </section>
          )}
          {tab === "docs" && (
            <section className="documents-page">
              <aside className="document-list">
                <div className="panel-title">
                  <FileText size={17} />
                  <h2>Entregables</h2>
                  <span className="pill">{exports.length}</span>
                </div>
                {exports.map((f, i) => (
                  <button
                    className={i === docIndex ? "selected" : ""}
                    key={f.path}
                    onClick={() => setDocIndex(i)}
                  >
                    <FileCode2 size={17} />
                    <span>
                      {f.path.split("/").at(-1)}
                      <small>
                        {f.path.includes("/")
                          ? f.path.substring(0, f.path.lastIndexOf("/"))
                          : "Proyecto"}
                      </small>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                ))}
              </aside>
              <div className="document-preview">
                <div className="document-toolbar">
                  <div>
                    <b>{exports[docIndex]?.path}</b>
                    <span>Vista previa · texto sin ejecutar</span>
                  </div>
                  <button
                    className="button secondary"
                    onClick={() => {
                      const f = exports[docIndex];
                      if (f)
                        download(
                          f.path.split("/").at(-1)!,
                          f.content,
                          "text/plain;charset=utf-8",
                        );
                    }}
                  >
                    <ArrowDownToLine size={15} />
                    Descargar archivo
                  </button>
                </div>
                <pre>{exports[docIndex]?.content}</pre>
              </div>
            </section>
          )}
        </main>
        <footer className="app-footer">
          <span>
            <span className="status-dot" />
            ReTech.IA Studio <b>{appVersion}</b>
          </span>
          <span>
            {plan.source === "ai"
              ? "Distribución propuesta por IA · Red calculada por reglas"
              : "Diseño local · Sin generación de IA"}
            <span className="footer-separator">/</span>
            {window.retech ? "Escritorio" : "Vista de navegador"}
          </span>
        </footer>
      </div>
      <input
        ref={fileInput}
        hidden
        type="file"
        accept=".json,.retech.json"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            if (file.size > 5_000_000)
              throw new Error("El archivo supera 5 MB.");
            replacePlan(validatePlan(JSON.parse(await file.text())));
            setToast("Proyecto abierto");
          } catch (err) {
            setNotice(errorText(err));
          } finally {
            e.target.value = "";
          }
        }}
      />
      {showSettings && (
        <SettingsModal
          current={settings}
          onClose={() => {
            setShowSettings(false);
            localStorage.setItem("retech-welcome", "1");
          }}
          onSaved={(s) => {
            const first = !settings?.hasKey;
            setSettings(s);
            setShowSettings(false);
            localStorage.setItem("retech-welcome", "1");
            if (first && s?.hasKey) setShowWizard(true);
            setToast(s?.hasKey ? "Conexión guardada" : "Conexión eliminada");
          }}
        />
      )}
      {showReferenceImport && (
        <Modal
          title="Vincular planos al editor"
          subtitle="Usa los planos como fondo para ajustar el diseño manualmente, sin una llamada de IA."
          onClose={() => {
            setShowReferenceImport(false);
            void disposePlanSources(referenceDraftsRef.current);
            setReferenceDrafts([]);
          }}
          wide
        >
          <FloorPlanImporter
            drafts={referenceDrafts}
            usage="reference"
            floors={plan.brief.floors}
            onChange={setReferenceDrafts}
            onBusy={setReferenceBusy}
          />
          <p className="help-text">
            Las imágenes se conservan en la biblioteca local de este equipo. El
            archivo JSON portable contiene las referencias; conserva también los
            originales para otro equipo.
          </p>
          <div className="modal-actions">
            <button
              className="button primary"
              disabled={referenceBusy || !referenceDrafts.length}
              onClick={saveReferences}
            >
              Guardar referencias
            </button>
          </div>
        </Modal>
      )}
      {showLibrary && (
        <Modal
          title="Biblioteca de proyectos"
          subtitle="Proyectos y revisiones conservados en este equipo."
          onClose={() => setShowLibrary(false)}
          wide
        >
          <ProjectLibrary
            current={plan}
            onOpen={(next) => {
              replacePlan(next);
              setShowLibrary(false);
              setToast("Proyecto recuperado de la biblioteca");
            }}
            onError={setNotice}
          />
        </Modal>
      )}
      {showWizard && (
        <ProjectWizard
          original={draftBrief ?? plan.brief}
          drafts={floorPlanDrafts}
          onDraftsChange={setFloorPlanDrafts}
          previousPlanCount={plan.floorPlanReferences?.length ?? 0}
          connected={!!settings?.hasKey && !!window.retech}
          onClose={() => setShowWizard(false)}
          onGenerate={generate}
        />
      )}
      {generating && (
        <div
          className="modal-backdrop generation-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Generando proyecto"
        >
          <div className="generation-card">
            <div className="generation-orbit">
              <Building2 size={35} />
              <Sparkles size={18} />
            </div>
            <span className="eyebrow">CONSTRUYENDO TU PROYECTO</span>
            <h2>Tu espacio empieza a tomar forma.</h2>
            <p>
              {generationPhase ||
                (elapsed < 8
                  ? "Interpretando requisitos y distribución…"
                  : elapsed < 25
                    ? "Preparando las plantas y las zonas de trabajo…"
                    : "Esperando la respuesta del proveedor y validando la distribución…")}
            </p>
            <div className="generation-progress">
              <i />
            </div>
            <span className="muted">
              {elapsed} s · Puedes cancelar sin perder el proyecto actual
            </span>
            <button
              className="button secondary"
              onClick={async () => {
                generationToken.current++;
                setGenerating(false);
                await window.retech?.cancelGeneration();
                setToast("Generación cancelada");
              }}
            >
              Cancelar generación
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="toast">
          <CheckCircle2 size={18} />
          {toast}
          <button aria-label="Cerrar notificación" onClick={() => setToast("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {help && (
        <Modal
          title="Tu estudio de redes, paso a paso"
          subtitle="Del edificio a la documentación de instalación."
          onClose={() => setHelp(false)}
        >
          <div className="help-steps">
            {[
              {
                title: "Conecta tu IA",
                text: "Usa tu clave de OpenAI, Anthropic, Gemini o una API compatible. También puedes usar un servidor local.",
              },
              {
                title: "Describe el edificio",
                text: "Define dimensiones, plantas, departamentos, equipos y necesidades. La descripción guía a la IA; los campos fijan los límites.",
              },
              {
                title: "Explora por capas",
                text: "Orbita, acerca la cámara, aísla una planta o separa niveles. Pulsa un equipo para conocer IP, VLAN y enlaces.",
              },
              {
                title: "Exporta la instalación",
                text: "Guarda el proyecto editable y exporta informe, inventario y plantillas de configuración. Revisa la propuesta antes de aplicarla.",
              },
            ].map((s, i) => (
              <div key={s.title}>
                <span>{i + 1}</span>
                <section>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </section>
              </div>
            ))}
          </div>
          <div className="notice">
            <Activity size={18} />
            <p>
              Los puntos de tráfico son una simulación visual de la topología,
              no mediciones de una red real. Un diseño local no interpreta
              libremente el texto mediante IA.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

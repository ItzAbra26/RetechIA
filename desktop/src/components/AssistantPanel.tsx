import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Bot,
  FileText,
  LoaderCircle,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import type { Plan, SettingsStatus } from "../domain/types";
import { assistantContext } from "../domain/assistant";
import type { AssistantAction, AssistantMessage } from "../domain/assistant";
import "./assistant.css";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export default function AssistantPanel({
  plan,
  settings,
  onConnect,
  onAction,
}: {
  plan: Plan;
  settings: SettingsStatus | null;
  onConnect: () => void;
  onAction: (action: AssistantAction) => void;
}) {
  const [messages, setMessages] = useState<AssistantMessage[]>([]),
    [question, setQuestion] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [includeLogs, setIncludeLogs] = useState(false),
    [preview, setPreview] = useState<string | null>(null),
    [confirmClear, setConfirmClear] = useState(false);
  const generation = useRef(0),
    messageBox = useRef<HTMLDivElement>(null);
  const bridge = window.retech?.assistant;
  useEffect(() => {
    const token = ++generation.current;
    setMessages([]);
    setLoading(true);
    setError("");
    setPreview(null);
    setBusy(false);
    Promise.all([bridge?.load(plan.id), bridge?.status(plan.id)])
      .then(([saved, status]) => {
        if (token === generation.current) {
          setMessages(saved || []);
          setBusy(!!status?.pending);
        }
      })
      .catch((e) => {
        if (token === generation.current) setError(errorText(e));
      })
      .finally(() => {
        if (token === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [plan.id, bridge]);
  useEffect(() => {
    if (!busy || !bridge) return;
    const token = generation.current;
    const timer = setInterval(() => {
      bridge
        .status(plan.id)
        .then(async (status) => {
          if (token !== generation.current) return;
          if (!status.pending) {
            setMessages(await bridge.load(plan.id));
            setBusy(false);
          }
        })
        .catch((e) => {
          if (token === generation.current) setError(errorText(e));
        });
    }, 2000);
    return () => clearInterval(timer);
  }, [busy, bridge, plan.id]);
  useEffect(
    () =>
      messageBox.current?.scrollTo({
        top: messageBox.current.scrollHeight,
        behavior: messages.length > 1 ? "smooth" : "auto",
      }),
    [messages.length, busy],
  );
  async function context() {
    if (!window.retech) return assistantContext(plan, [], []);
    const connections = await window.retech.remote.list(plan.id);
    const observations = includeLogs ? await bridge!.observations(plan.id) : [];
    return assistantContext(plan, connections, observations);
  }
  async function send() {
    if (!question.trim() || busy || !bridge) return;
    const token = generation.current,
      text = question.trim(),
      previous = messages;
    setBusy(true);
    setError("");
    setQuestion("");
    setPreview(null);
    setMessages([
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "user",
        text,
        at: new Date().toISOString(),
      },
    ]);
    try {
      const response = await bridge.ask({
        projectId: plan.id,
        question: text,
        context: await context(),
        history: previous,
      });
      if (token === generation.current)
        setMessages([
          ...previous,
          {
            id: crypto.randomUUID(),
            role: "user",
            text,
            at: new Date().toISOString(),
          },
          response,
        ]);
    } catch (e) {
      if (token === generation.current) {
        setError(errorText(e));
        try {
          setMessages(await bridge.load(plan.id));
        } catch {
          /* Preserve the visible question if storage is unavailable. */
        }
      }
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  function exportConversation() {
    const text = messages
      .map(
        (item) =>
          `${item.role === "user" ? "Tú" : "ReTech.IA"} · ${item.at}\n\n${item.text}${item.actions?.length ? "\n\nAcciones propuestas:\n" + item.actions.map((action) => `${action.title}\n${action.explanation}\n${action.command || ""}`).join("\n\n") : ""}`,
      )
      .join("\n\n---\n\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "Conversacion-ReTechIA.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <section className="assistant-page content-page">
      <div className="content-heading">
        <div>
          <span className="eyebrow">ASISTENTE DEL PROYECTO</span>
          <h2>Una conversación con contexto.</h2>
          <p>
            Consulta el edificio, la red prevista y los resultados de
            mantenimiento que decidas compartir.
          </p>
        </div>
        <button className="button secondary" onClick={onConnect}>
          <Settings2 size={15} />
          {settings ? "Cambiar conexión" : "Conectar mi IA"}
        </button>
      </div>
      <div className="assistant-layout">
        <div className="assistant-conversation">
          <header>
            <span>
              <Bot size={19} />
              <b>Asistente ReTech.IA</b>
            </span>
            <small>
              {settings
                ? `${settings.provider} · ${settings.model}`
                : "Sin conexión de IA"}
            </small>
            <button
              className="text-button"
              disabled={!messages.length || busy}
              onClick={exportConversation}
            >
              <ArrowDownToLine size={14} />
              Exportar
            </button>
          </header>
          <div
            ref={messageBox}
            className="assistant-messages"
            role="log"
            aria-label="Conversación del proyecto"
            aria-live="polite"
          >
            {loading ? (
              <p className="assistant-loading">
                <LoaderCircle className="spin" size={17} />
                Abriendo conversación…
              </p>
            ) : !messages.length ? (
              <div className="assistant-welcome">
                <Sparkles size={30} />
                <h3>Del plano a una decisión concreta.</h3>
                <p>
                  Puedo explicar la red, localizar límites de ingeniería y
                  ayudarte a interpretar un diagnóstico. Las acciones propuestas
                  se revisan por separado antes de ejecutarlas.
                </p>
                {[
                  "Resume la red y sus principales límites.",
                  "¿Qué materiales siguen sin cotizar?",
                  "¿Qué debo revisar antes de instalar este diseño?",
                ].map((example) => (
                  <button key={example} onClick={() => setQuestion(example)}>
                    {example}
                    <ArrowRight size={14} />
                  </button>
                ))}
              </div>
            ) : (
              messages.map((item) => (
                <article
                  key={item.id}
                  className={`assistant-message ${item.role}`}
                >
                  <div>
                    <span>{item.role === "user" ? "Tú" : "ReTech.IA"}</span>
                    <small>
                      {new Date(item.at).toLocaleTimeString("es-ES", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                  </div>
                  <p>{item.text}</p>
                  {item.actions?.map((action) => (
                    <section className="assistant-action" key={action.id}>
                      <span>
                        {action.risk === "change"
                          ? "PROPUESTA DE CAMBIO"
                          : "CONSULTA / REVISIÓN"}
                      </span>
                      <h4>{action.title}</h4>
                      <p>{action.explanation}</p>
                      {action.command && <pre>{action.command}</pre>}
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() => onAction(action)}
                      >
                        {action.kind === "inspect"
                          ? "Abrir revisión técnica"
                          : "Preparar en mantenimiento"}
                        <ArrowRight size={14} />
                      </button>
                    </section>
                  ))}
                </article>
              ))
            )}
            {busy && (
              <div className="assistant-thinking">
                <LoaderCircle className="spin" size={16} />
                Consultando tu conexión de IA… Puedes seguir trabajando en otras
                vistas.
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className="feedback error">
              {error}
            </p>
          )}
          <form
            className="assistant-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <textarea
              aria-label="Mensaje al asistente"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={3}
              maxLength={8000}
              placeholder="Pregunta sobre este proyecto o los diagnósticos compartidos…"
              disabled={loading}
            />
            <div>
              <small>
                {messages.length}/60 mensajes · Consulta a tu proveedor
              </small>
              {busy ? (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => void bridge?.cancel(plan.id)}
                >
                  <Square size={14} />
                  Cancelar consulta
                </button>
              ) : (
                <button
                  className="button primary"
                  disabled={
                    !question.trim() ||
                    !settings?.hasKey ||
                    loading ||
                    !bridge ||
                    messages.length > 58
                  }
                >
                  <Send size={15} />
                  Enviar
                </button>
              )}
            </div>
          </form>
        </div>
        <aside className="assistant-context">
          <section>
            <FileText size={20} />
            <h3>Contexto del proyecto</h3>
            <p>
              Requisitos, salas, inventario previsto, enlaces, VLAN, revisión
              técnica, presupuesto y parámetros Wi-Fi.
            </p>
            <div className="assistant-context-facts">
              <span>{plan.brief.name}</span>
              <span>{plan.devices.length} equipos previstos</span>
              <span>{plan.brief.floors} plantas</span>
            </div>
          </section>
          <section>
            <ShieldCheck size={20} />
            <h3>Resultados que compartes</h3>
            <p>
              Las conexiones guardadas aportan nombre, IP, usuario y sistema.
              Las contraseñas y claves privadas no forman parte del contexto.
            </p>
            <label className="check-row">
              <input
                type="checkbox"
                checked={includeLogs}
                onChange={(e) => {
                  setIncludeLogs(e.target.checked);
                  setPreview(null);
                }}
              />
              Incluir hasta cinco resultados remotos de esta sesión
            </label>
            <p>
              Se incluyen hasta 24.000 caracteres por resultado. Los registros
              pueden contener información sensible. Revisa el contexto antes de
              enviarlo al proveedor, también si utilizas una CLI.
            </p>
            <button
              className="button secondary"
              disabled={busy || loading}
              onClick={async () => {
                try {
                  setPreview(await context());
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              Revisar contexto enviado
            </button>
          </section>
          <section>
            <h3>Conservación local</h3>
            <p>
              La conversación se guarda cifrada en este equipo. Conserva hasta
              60 mensajes; exporta antes de limpiarla. Las consultas pendientes
              continúan al cambiar de vista.
            </p>
            {confirmClear ? (
              <div>
                <p>¿Vaciar la conversación guardada de este proyecto?</p>
                <button
                  className="text-button danger"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      await bridge?.save(plan.id, []);
                      setMessages([]);
                      setConfirmClear(false);
                    } catch (e) {
                      setError(errorText(e));
                    }
                  }}
                >
                  Vaciar conversación
                </button>
                <button
                  className="text-button"
                  onClick={() => setConfirmClear(false)}
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                className="text-button danger"
                disabled={busy || !messages.length}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={13} />
                Limpiar conversación
              </button>
            )}
          </section>
        </aside>
      </div>
      {preview !== null && (
        <details className="assistant-context-preview" open>
          <summary>Contexto que se enviaría ahora</summary>
          <pre>{preview}</pre>
          <button className="button secondary" onClick={() => setPreview(null)}>
            Cerrar contexto
          </button>
        </details>
      )}
    </section>
  );
}

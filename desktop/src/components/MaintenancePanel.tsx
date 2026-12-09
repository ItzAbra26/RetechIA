import { useEffect, useState } from "react";
import type {
  ConfigurationBackup,
  ConnectionProfile,
  RemoteEvent,
  ServicePlan,
} from "../domain/operations";
import "./maintenance.css";
export default function MaintenancePanel({
  profile,
  sessionId,
}: {
  profile: ConnectionProfile;
  sessionId?: string;
}) {
  const remote = window.retech!.remote,
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [output, setOutput] = useState(""),
    [service, setService] = useState(
      profile.platform === "routeros" ? "ssh" : "",
    ),
    [action, setAction] = useState("status"),
    [review, setReview] = useState<ServicePlan | null>(null),
    [source, setSource] = useState("system"),
    [logName, setLogName] = useState(""),
    [lines, setLines] = useState(100),
    [file, setFile] = useState(""),
    [label, setLabel] = useState("Configuración"),
    [backups, setBackups] = useState<ConfigurationBackup[]>([]),
    [preview, setPreview] = useState<ConfigurationBackup | null>(null),
    [metrics, setMetrics] = useState<RemoteEvent[]>([]);
  useEffect(() => {
    let active = true;
    setOutput("");
    setPreview(null);
    setReview(null);
    setError("");
    setService(profile.platform === "routeros" ? "ssh" : "");
    Promise.all([remote.backups(profile.id), remote.healthHistory(profile.id)])
      .then(([b, h]) => {
        if (active) {
          setBackups(b);
          setMetrics(h);
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [profile.id, sessionId]);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setBackups(await remote.backups(profile.id));
  }
  return (
    <div className="maintenance-tools">
      <header>
        <h3>Servicios, registros y recuperación</h3>
        <p>
          {profile.host} · {profile.username} · {profile.platform}. Las acciones
          usan la sesión SSH y sus permisos.
        </p>
      </header>
      {error && (
        <p className="feedback" role="alert">
          {error}
        </p>
      )}
      <section>
        <h4>Salud del equipo</h4>
        <p>
          El monitor recoge métricas cada 30 segundos si la sesión SSH está
          conectada y avisa al alcanzar un 90 % de CPU, memoria o disco. El
          puerto TCP se comprueba por separado.
        </p>
        <button
          className="button secondary"
          disabled={!sessionId || busy}
          onClick={() =>
            void run(async () => {
              const value = await remote.health(sessionId!);
              setMetrics([value, ...metrics]);
            })
          }
        >
          Recoger métricas ahora
        </button>
        {metrics[0] && (
          <p className="maintenance-metrics">
            {["cpuPercent", "memoryPercent", "diskPercent"].map((key) => {
              const value = metrics[0][key as keyof RemoteEvent];
              return (
                <span key={key}>
                  {
                    {
                      cpuPercent: "CPU",
                      memoryPercent: "Memoria",
                      diskPercent: "Disco",
                    }[key]
                  }
                  :{" "}
                  {typeof value === "number"
                    ? `${value.toFixed(1)} %`
                    : "No disponible"}
                </span>
              );
            })}
            <span>
              Actividad:{" "}
              {metrics[0].uptime || metrics[0].load || "No disponible"}
            </span>
          </p>
        )}
        <details>
          <summary>Historial de métricas · {metrics.length}</summary>
          <div className="maintenance-history">
            {metrics.slice(0, 200).map((m, i) => (
              <div key={`${m.checkedAt}-${i}`}>
                {new Date(m.checkedAt || "").toLocaleString("es-ES")} · CPU{" "}
                {m.cpuPercent?.toFixed(1) ?? "—"} % · RAM{" "}
                {m.memoryPercent?.toFixed(1) ?? "—"} % · Disco{" "}
                {m.diskPercent?.toFixed(1) ?? "—"} %
              </div>
            ))}
          </div>
        </details>
      </section>
      <section>
        <h4>Gestionar un servicio</h4>
        <div className="maintenance-fields">
          <label>
            Nombre del servicio
            <input
              value={service}
              maxLength={120}
              placeholder={
                profile.platform === "linux"
                  ? "sshd.service"
                  : "Nombre del servicio"
              }
              onChange={(e) => {
                setService(e.target.value);
                setReview(null);
              }}
            />
          </label>
          <label>
            Acción
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setReview(null);
              }}
            >
              {[
                ["list", "Listar"],
                ["status", "Estado"],
                ["start", "Iniciar / habilitar"],
                ["stop", "Detener / deshabilitar"],
                ["restart", "Reiniciar"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="button secondary"
          disabled={!sessionId || busy || (!service && action !== "list")}
          onClick={() =>
            void run(async () =>
              setReview(
                await remote.servicePlan(sessionId!, service || "all", action),
              ),
            )
          }
        >
          Preparar acción
        </button>
        {review && (
          <div className="command-review">
            <b>
              {review.change ? "Cambio en el equipo" : "Consulta de lectura"} ·{" "}
              {review.host} · {review.username}
            </b>
            <pre>{review.command}</pre>
            {review.change && (
              <p>
                Detener red, acceso remoto o servicios dependientes puede
                interrumpir la sesión. La cuenta debe tener los permisos
                necesarios.
              </p>
            )}
            <button
              className="button primary"
              disabled={!sessionId || busy}
              onClick={() =>
                void run(async () => {
                  const result = await remote.execute(
                    sessionId!,
                    review.command,
                    review.title,
                  );
                  setOutput(
                    `Salida ${result.exitCode ?? "sin código"}\n${result.output}`,
                  );
                  setReview(null);
                })
              }
            >
              Ejecutar esta acción
            </button>
          </div>
        )}
      </section>
      <section>
        <h4>Consultar registros</h4>
        <div className="maintenance-fields">
          <label>
            Origen
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="system">Sistema</option>
              {profile.platform === "windows" ? (
                <option value="application">Aplicación</option>
              ) : profile.platform === "linux" ? (
                <>
                  <option value="service">Servicio / journal</option>
                  <option value="file">Archivo de registro</option>
                </>
              ) : null}
            </select>
          </label>
          <label>
            Servicio o ruta
            <input
              value={logName}
              maxLength={4096}
              onChange={(e) => setLogName(e.target.value)}
              disabled={source === "system" || source === "application"}
            />
          </label>
          <label>
            Líneas / eventos
            <input
              type="number"
              min="1"
              max="1000"
              value={lines}
              onChange={(e) => setLines(Number(e.target.value))}
            />
          </label>
        </div>
        <button
          className="button secondary"
          disabled={!sessionId || busy}
          onClick={() =>
            void run(async () => {
              const result = await remote.logs(
                sessionId!,
                source,
                logName,
                lines,
              );
              setOutput(result.output);
            })
          }
        >
          Leer registros
        </button>
      </section>
      <section>
        <h4>Copias de configuración</h4>
        <p>
          Copias locales cifradas con la protección de este Windows, hasta 10 MB
          por archivo. Restaurar crea primero una copia del estado anterior.
          RouterOS usa exportación de texto: no incluye secretos ocultos ni
          sustituye una copia completa del sistema.
        </p>
        <div className="maintenance-fields">
          <label>
            Etiqueta
            <input
              value={label}
              maxLength={150}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          {profile.platform !== "routeros" && (
            <label>
              Archivo remoto
              <input
                value={file}
                maxLength={4096}
                placeholder="/etc/servicio/config.conf"
                onChange={(e) => setFile(e.target.value)}
              />
            </label>
          )}
        </div>
        <button
          className="button primary"
          disabled={
            !sessionId || busy || (profile.platform !== "routeros" && !file)
          }
          onClick={() =>
            void run(async () => {
              await remote.createBackup(
                sessionId!,
                profile.platform === "routeros" ? "routeros" : "file",
                file,
                label,
              );
              await refresh();
            })
          }
        >
          Crear copia cifrada
        </button>
        <div className="maintenance-backups">
          {backups.map((b) => (
            <div key={b.id}>
              <span>
                <b>{b.label}</b>
                <small>
                  {new Date(b.createdAt).toLocaleString("es-ES")} · {b.file} ·{" "}
                  {(b.size / 1024).toFixed(1)} KB
                </small>
              </span>
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setPreview(await remote.previewBackup(b.id)),
                  )
                }
              >
                Ver / recuperar
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (
                      confirm(
                        "Se exportará el contenido descifrado al archivo que elijas.",
                      )
                    )
                      await remote.exportBackup(b.id);
                  })
                }
              >
                Exportar
              </button>
              <button
                className="text-button danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (confirm("¿Eliminar esta copia local?")) {
                      await remote.removeBackup(b.id);
                      await refresh();
                      if (preview?.id === b.id) setPreview(null);
                    }
                  })
                }
              >
                Eliminar
              </button>
            </div>
          ))}
        </div>
        {preview && (
          <div className="command-review">
            <b>
              Recuperación en {profile.host} · {preview.file}
            </b>
            <code>SHA-256 {preview.sha256}</code>
            <pre>
              {preview.preview}
              {preview.truncated ? "\n[Vista previa recortada]" : ""}
            </pre>
            <p>
              Se creará una copia previa y después se restaurará esta
              configuración. Los archivos requieren sustitución atómica del
              servidor SFTP. Una importación RouterOS puede aplicar cambios
              parciales y necesita revisión de la salida.
            </p>
            <button
              className="button primary"
              disabled={!sessionId || busy}
              onClick={() =>
                void run(async () => {
                  const result = await remote.restoreBackup(
                    sessionId!,
                    preview.id,
                    true,
                  );
                  setOutput(`${result.output}\n${result.note || ""}`);
                  setPreview(null);
                  await refresh();
                })
              }
            >
              Restaurar esta copia en el destino indicado
            </button>
          </div>
        )}
      </section>
      {output && (
        <div className="command-result">
          <h4>Resultado de la intervención</h4>
          <pre>{output}</pre>
        </div>
      )}
    </div>
  );
}

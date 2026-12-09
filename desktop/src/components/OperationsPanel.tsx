import { useEffect, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Download,
  File,
  Folder,
  FolderOpen,
  History,
  KeyRound,
  LoaderCircle,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Plan } from "../domain/types";
import type { AssistantAction } from "../domain/assistant";
import type {
  AuditEvent,
  CommandResult,
  ConnectionInput,
  ConnectionProfile,
  HostKeyChallenge,
  RemoteEvent,
  RemoteFile,
} from "../domain/operations";
import RemoteTerminal from "./RemoteTerminal";
import MaintenancePanel from "./MaintenancePanel";
import RemoteDesktop from "./RemoteDesktop";
import "./operations.css";

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
type View = "terminal" | "diagnostics" | "files" | "history" | "maintenance";
export default function OperationsPanel({
  plan,
  selectedDeviceId,
  onError,
  requestedAction,
  onActionConsumed,
  initialProfileId,
}: {
  plan: Plan;
  selectedDeviceId: string | null;
  onError: (message: string) => void;
  requestedAction?: AssistantAction | null;
  onActionConsumed?: () => void;
  initialProfileId?: string | null;
}) {
  const remote = window.retech?.remote;
  const [profiles, setProfiles] = useState<ConnectionProfile[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [form, setForm] = useState<ConnectionInput>(() => blank()),
    [view, setView] = useState<View>("terminal"),
    [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [editing, setEditing] = useState(true);
  const [sessions, setSessions] = useState<{ id: string; profileId: string }[]>(
      [],
    ),
    [health, setHealth] = useState<Record<string, RemoteEvent>>({}),
    [monitored, setMonitored] = useState<Set<string>>(new Set()),
    [audit, setAudit] = useState<AuditEvent[]>([]);
  const [challenge, setChallenge] = useState<HostKeyChallenge | null>(null),
    [challengeProfile, setChallengeProfile] = useState(""),
    [result, setResult] = useState<CommandResult | null>(null),
    [command, setCommand] = useState(""),
    [review, setReview] = useState(false),
    [directory, setDirectory] = useState("."),
    [files, setFiles] = useState<RemoteFile[]>([]),
    [overwrite, setOverwrite] = useState(false),
    [removeConfirm, setRemoveConfirm] = useState(false);
  const generation = useRef(0);
  const [desktopProfile, setDesktopProfile] =
    useState<ConnectionProfile | null>(null);
  const [ready, setReady] = useState(false);
  const session = sessions.find((item) => item.profileId === selected),
    profile = profiles.find((item) => item.id === selected);
  function blank(): ConnectionInput {
    const device = plan.devices.find((item) => item.id === selectedDeviceId);
    return {
      projectId: plan.id,
      label: device?.label || "",
      host: device?.ip || "",
      port: 22,
      rdpPort: 3389,
      username: "",
      auth: "password",
      platform: "linux",
      keyPath: "",
      deviceId: device?.id,
      remember: false,
    };
  }
  function choose(value: ConnectionProfile) {
    setSelected(value.id);
    setForm({
      ...value,
      password: "",
      passphrase: "",
      remember: value.credentialStored,
    });
    setEditing(false);
    setChallenge(null);
    setResult(null);
    setFiles([]);
    setDirectory(".");
    setRemoveConfirm(false);
    setNotice("");
    setReview(false);
  }
  useEffect(() => {
    const token = ++generation.current;
    setProfiles([]);
    setReady(false);
    setSelected(null);
    setForm(blank());
    setEditing(true);
    setResult(null);
    if (!remote) return;
    Promise.all([
      remote.list(plan.id),
      remote.sessions(),
      remote.audit(plan.id),
      remote.monitors(),
    ])
      .then(([connections, active, events, monitors]) => {
        if (token !== generation.current) return;
        setProfiles(connections);
        setSessions(active);
        setAudit(events);
        setReady(true);
        setMonitored(new Set(monitors));
        const existing =
          connections.find((item) => item.id === initialProfileId) ||
          connections.find((item) => item.deviceId === selectedDeviceId) ||
          connections[0];
        if (existing) choose(existing);
      })
      .catch((e) => onError(message(e)));
    return () => {
      generation.current++;
    };
  }, [plan.id]);
  useEffect(() => {
    if (!requestedAction || !ready) return;
    const target = profiles.find(
      (item) => item.id === requestedAction.connectionId,
    );
    if (!target) {
      setNotice(
        "La conexión de esa propuesta ya no existe en el proyecto. Revisa el destino antes de continuar.",
      );
      onActionConsumed?.();
      return;
    }
    choose(target);
    setView("diagnostics");
    if (requestedAction.kind === "command") {
      setCommand(requestedAction.command || "");
      setReview(true);
      setNotice(
        `${requestedAction.title}: revisa el destino y el comando antes de ejecutarlo.`,
      );
    } else
      setNotice(
        "Conecta por SSH y pulsa Recoger diagnóstico. Esta propuesta no ejecuta nada automáticamente.",
      );
    onActionConsumed?.();
  }, [requestedAction?.id, ready, profiles]);
  useEffect(
    () =>
      remote?.onEvent((event) => {
        if (
          (event.type === "health" || event.type === "metrics") &&
          event.profileId
        )
          setHealth((previous) => ({
            ...previous,
            [event.profileId!]: { ...previous[event.profileId!], ...event },
          }));
        if (event.type === "closed")
          setSessions((previous) =>
            previous.filter((item) => item.id !== event.sessionId),
          );
      }),
    [remote],
  );
  async function action(name: string, work: () => Promise<void>) {
    const token = generation.current;
    setBusy(name);
    setNotice("");
    try {
      await work();
    } catch (e) {
      if (token === generation.current) setNotice(message(e));
    } finally {
      if (token === generation.current) setBusy("");
    }
  }
  async function save() {
    if (!remote)
      throw new Error("El mantenimiento requiere la aplicación de escritorio.");
    const value = await remote.save(form);
    setProfiles((previous) => [
      ...previous.filter((item) => item.id !== value.id),
      value,
    ]);
    setSelected(value.id);
    setForm({
      ...value,
      password: "",
      passphrase: "",
      remember: value.credentialStored,
    });
    setEditing(false);
    return value;
  }
  async function connect(profileId?: string) {
    if (!remote) return;
    const value = profileId
      ? profiles.find((item) => item.id === profileId)
      : await save();
    if (!value) return;
    const response = await remote.connect(value.id);
    if (response.challenge) {
      setChallenge(response.challenge);
      setChallengeProfile(value.id);
    } else if (response.sessionId) {
      setSessions((previous) => [
        ...previous.filter((item) => item.profileId !== value.id),
        { id: response.sessionId!, profileId: value.id },
      ]);
      setView(review ? "diagnostics" : "terminal");
      setChallenge(null);
      setAudit(await remote.audit(plan.id));
    }
  }
  async function readFiles(path = directory) {
    if (!session || !remote) return;
    setFiles(await remote.files(session.id, path));
    setDirectory(path);
  }
  const set = <K extends keyof ConnectionInput>(
    key: K,
    value: ConnectionInput[K],
  ) => setForm((previous) => ({ ...previous, [key]: value }));
  return (
    <section className="operations-page content-page">
      <div className="content-heading">
        <div>
          <span className="eyebrow">OPERACIONES Y MANTENIMIENTO</span>
          <h2>Del diseño al equipo real.</h2>
          <p>
            Conexiones autenticadas, terminal, archivos y diagnóstico. Las IP
            del diseño son propuestas hasta que las asocias a un equipo real.
          </p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setSelected(null);
            setForm(blank());
            setEditing(true);
            setChallenge(null);
            setNotice("");
          }}
        >
          <Plus size={16} />
          Nueva conexión
        </button>
      </div>
      {!remote && (
        <p className="feedback error">
          Abre ReTech.IA de escritorio para conectar con equipos.
        </p>
      )}
      <div className="operations-layout">
        <aside className="connection-library">
          <div className="connection-library-title">
            <Monitor size={17} />
            <b>Equipos del proyecto</b>
            <span>{profiles.length}</span>
          </div>
          {profiles.map((item) => (
            <button
              key={item.id}
              className={`connection-card ${selected === item.id ? "selected" : ""}`}
              onClick={() => choose(item)}
            >
              <span
                className={`connection-dot ${health[item.id]?.reachable ? "reachable" : ""}`}
              />
              <span>
                <b>{item.label}</b>
                <small>
                  {item.host}:{item.port}
                </small>
                <small>
                  {sessions.some((s) => s.profileId === item.id)
                    ? "SSH conectado"
                    : health[item.id]
                      ? health[item.id].reachable
                        ? `${health[item.id].latencyMs} ms · servicio accesible`
                        : health[item.id].reason
                      : item.platform}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
          {!profiles.length && (
            <div className="operations-empty">
              <Monitor size={27} />
              <h3>Asocia tu primer equipo</h3>
              <p>
                Selecciona un dispositivo del edificio o introduce su dirección
                real. No se realizan conexiones al abrir esta vista.
              </p>
            </div>
          )}
        </aside>
        <div className="operations-main">
          <section className="connection-detail">
            <div className="connection-detail-heading">
              <div>
                <Monitor size={20} />
                <span>
                  <h3>{profile?.label || "Configurar conexión"}</h3>
                  <small>
                    {profile
                      ? `${profile.username || "Usuario pendiente"} · ${profile.host}`
                      : "Datos de acceso al equipo que administras"}
                  </small>
                </span>
              </div>
              {profile && (
                <button
                  className="button secondary"
                  onClick={() => setEditing(!editing)}
                >
                  {editing ? "Ocultar ajustes" : "Editar conexión"}
                </button>
              )}
            </div>
            {editing && (
              <form
                className="connection-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void action("save", async () => {
                    await save();
                    setNotice("Conexión guardada.");
                  });
                }}
              >
                <label>
                  Nombre
                  <input
                    required
                    value={form.label}
                    onChange={(e) => set("label", e.target.value)}
                    maxLength={100}
                  />
                </label>
                <label>
                  Asociar al diseño
                  <select
                    value={form.deviceId || ""}
                    onChange={(e) =>
                      set("deviceId", e.target.value || undefined)
                    }
                  >
                    <option value="">Sin dispositivo asociado</option>
                    {plan.devices.map((device) => (
                      <option key={device.id} value={device.id}>
                        {device.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  IP o nombre real
                  <input
                    required
                    value={form.host}
                    onChange={(e) => set("host", e.target.value)}
                    placeholder="192.168.1.25"
                  />
                </label>
                <label>
                  Sistema
                  <select
                    value={form.platform}
                    onChange={(e) =>
                      set(
                        "platform",
                        e.target.value as ConnectionInput["platform"],
                      )
                    }
                  >
                    <option value="linux">Linux / Unix</option>
                    <option value="windows">Windows</option>
                    <option value="routeros">MikroTik RouterOS</option>
                  </select>
                </label>
                <label>
                  Puerto SSH
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.port}
                    onChange={(e) => set("port", Number(e.target.value))}
                  />
                </label>
                <label>
                  Puerto RDP
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.rdpPort}
                    onChange={(e) => set("rdpPort", Number(e.target.value))}
                  />
                </label>
                <label>
                  Usuario SSH
                  <input
                    value={form.username}
                    onChange={(e) => set("username", e.target.value)}
                    autoComplete="off"
                    placeholder="usuario"
                  />
                </label>
                <label>
                  Autenticación
                  <select
                    value={form.auth}
                    onChange={(e) =>
                      set("auth", e.target.value as ConnectionInput["auth"])
                    }
                  >
                    <option value="password">Contraseña</option>
                    <option value="key">Clave privada</option>
                    <option value="agent">Agente SSH del sistema</option>
                  </select>
                </label>
                {form.auth === "password" && (
                  <label className="wide">
                    Contraseña{" "}
                    <small>
                      Vacía conserva la credencial disponible para la misma
                      identidad
                    </small>
                    <input
                      type="password"
                      value={form.password || ""}
                      onChange={(e) => set("password", e.target.value)}
                      autoComplete="new-password"
                    />
                  </label>
                )}
                {form.auth === "key" && (
                  <>
                    <label className="wide">
                      Clave privada
                      <div className="connection-key">
                        <input
                          value={form.keyPath}
                          onChange={(e) => set("keyPath", e.target.value)}
                        />
                        <button
                          type="button"
                          className="button secondary"
                          aria-label="Elegir clave privada"
                          onClick={() =>
                            void action("key", async () => {
                              const file = await remote?.chooseKey();
                              if (file) set("keyPath", file);
                            })
                          }
                        >
                          <FolderOpen size={16} />
                        </button>
                      </div>
                    </label>
                    <label className="wide">
                      Frase de la clave
                      <input
                        type="password"
                        value={form.passphrase || ""}
                        onChange={(e) => set("passphrase", e.target.value)}
                        autoComplete="new-password"
                      />
                    </label>
                  </>
                )}
                {form.auth !== "agent" && (
                  <label className="check-row wide">
                    <input
                      type="checkbox"
                      checked={!!form.remember}
                      onChange={(e) => set("remember", e.target.checked)}
                    />
                    Recordar credencial cifrada en este equipo
                  </label>
                )}
                <p className="help-text wide">
                  Las credenciales quedan fuera de los proyectos y
                  exportaciones. RDP solicita el acceso en el cliente de
                  Windows. SSH necesita un servidor activo en el destino.
                </p>
                <div className="connection-form-actions wide">
                  <button className="button primary" disabled={!!busy}>
                    <Save size={15} />
                    Guardar conexión
                  </button>
                </div>
              </form>
            )}
            <div className="connection-actions">
              <button
                className="button primary"
                disabled={!!busy || !remote || (!form.host && !profile)}
                onClick={() => void action("connect", () => connect())}
              >
                {busy === "connect" ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <Terminal size={15} />
                )}
                Conectar SSH
              </button>
              {session && (
                <button
                  className="button secondary"
                  disabled={!!busy}
                  onClick={() =>
                    void action("disconnect", async () => {
                      await remote!.disconnect(session.id);
                      setSessions((previous) =>
                        previous.filter((item) => item.id !== session.id),
                      );
                    })
                  }
                >
                  <X size={15} />
                  Desconectar
                </button>
              )}
              <button
                className="button secondary"
                disabled={!!busy || !remote || !form.host}
                onClick={() =>
                  void action("rdp", async () => {
                    const value = await save();
                    await remote!.rdp(value.id);
                    setAudit(await remote!.audit(plan.id));
                  })
                }
              >
                <Monitor size={15} />
                Escritorio remoto
              </button>
              <button
                className="button secondary"
                disabled={!!busy || !remote || !form.host}
                onClick={() =>
                  void action("desktop", async () => {
                    const value = await save();
                    setDesktopProfile(value);
                  })
                }
              >
                <Monitor size={15} />
                Escritorio integrado
              </button>
              <button
                className="button secondary"
                disabled={!!busy || !remote || !form.host}
                onClick={() =>
                  void action("probe", async () => {
                    const value = await save(),
                      state = await remote!.probe(value.id);
                    setHealth((previous) => ({
                      ...previous,
                      [value.id]: state,
                    }));
                    setNotice(`${state.reason} · ${state.latencyMs} ms`);
                  })
                }
              >
                <Activity size={15} />
                Comprobar servicio
              </button>
              {profile && (
                <button
                  className="button secondary"
                  disabled={!!busy}
                  onClick={() =>
                    void action("monitor", async () => {
                      if (monitored.has(profile.id)) {
                        await remote!.stopMonitor(profile.id);
                        setMonitored((previous) => {
                          const next = new Set(previous);
                          next.delete(profile.id);
                          return next;
                        });
                      } else {
                        await remote!.monitor(profile.id, 30);
                        setMonitored(
                          (previous) => new Set([...previous, profile.id]),
                        );
                      }
                    })
                  }
                >
                  {monitored.has(profile.id)
                    ? "Detener monitor"
                    : "Monitorizar cada 30 s"}
                </button>
              )}
            </div>
            {profile && (
              <p className="connection-security">
                <ShieldCheck size={14} />
                {profile.credentialStored
                  ? "Credencial protegida por el sistema"
                  : profile.credentialAvailable
                    ? "Credencial de sesión o agente"
                    : "Sin credencial SSH disponible"}{" "}
                · El monitor comprueba el puerto SSH y recoge métricas cuando
                hay una sesión conectada. Consulta los detalles en Servicios y
                copias.
              </p>
            )}
            {notice && (
              <p role="status" className="feedback">
                {notice}
              </p>
            )}
            {challenge && (
              <section className="ssh-host-key" role="alert">
                <KeyRound size={20} />
                <div>
                  <h3>
                    {challenge.previous
                      ? "La clave del equipo ha cambiado"
                      : "Verifica la identidad del equipo"}
                  </h3>
                  <p>
                    {challenge.host}:{challenge.port}
                  </p>
                  <code>{challenge.fingerprint}</code>
                  {challenge.previous && (
                    <p>
                      Huella anterior: <code>{challenge.previous}</code>
                    </p>
                  )}
                  <p>
                    Compara esta huella con la del administrador o la consola
                    del equipo antes de confiar.
                  </p>
                  <div>
                    <button
                      className="button primary"
                      disabled={!!busy}
                      onClick={() =>
                        void action("trust", async () => {
                          await remote!.trust(
                            challengeProfile,
                            challenge.fingerprint,
                          );
                          await connect(challengeProfile);
                        })
                      }
                    >
                      Confiar en esta clave y conectar
                    </button>
                    <button
                      className="button secondary"
                      onClick={() => setChallenge(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </section>
            )}
          </section>
          <section className="remote-workspace">
            <nav
              className="operations-tabs"
              aria-label="Herramientas de mantenimiento"
            >
              {(
                [
                  ["terminal", "Terminal", Terminal],
                  ["diagnostics", "Diagnóstico", Activity],
                  ["files", "Archivos SFTP", Folder],
                  ["maintenance", "Servicios y copias", Save],
                  ["history", "Historial", History],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  className={view === id ? "active" : ""}
                  onClick={() => {
                    setView(id);
                    if (id === "history")
                      void action("history", async () =>
                        setAudit(await remote!.audit(plan.id)),
                      );
                  }}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </nav>
            {view === "terminal" &&
              (session ? (
                <RemoteTerminal sessionId={session.id} onError={setNotice} />
              ) : (
                <div className="operations-empty">
                  <Terminal size={30} />
                  <h3>Tu terminal SSH, dentro de ReTech.</h3>
                  <p>
                    Conecta un equipo para administrar su sesión. Puedes volver
                    a esta vista mientras la conexión permanezca abierta.
                  </p>
                </div>
              ))}
            {view === "diagnostics" && (
              <div className="operations-diagnostics">
                <div className="operations-section-title">
                  <div>
                    <h3>Diagnóstico del equipo conectado</h3>
                    <p>
                      Consulta de sistema, memoria, discos, red, DNS y
                      servicios; no aplica reparaciones.
                    </p>
                  </div>
                  <button
                    className="button primary"
                    disabled={!session || !!busy}
                    onClick={() =>
                      void action("diagnose", async () =>
                        setResult(await remote!.diagnose(session!.id)),
                      )
                    }
                  >
                    {busy === "diagnose" ? (
                      <LoaderCircle className="spin" size={15} />
                    ) : (
                      <Activity size={15} />
                    )}
                    Recoger diagnóstico
                  </button>
                </div>
                {result && (
                  <div className="command-result">
                    <span>
                      {new Date(result.finishedAt).toLocaleString("es-ES")} ·
                      Salida {result.exitCode ?? "sin código"}
                    </span>
                    <pre>
                      {result.output || "El comando no produjo salida."}
                    </pre>
                  </div>
                )}
                <details className="manual-command">
                  <summary>Ejecutar un comando revisado</summary>
                  <p>
                    El comando se ejecuta en el servidor con los permisos de la
                    cuenta SSH.
                  </p>
                  <textarea
                    value={command}
                    onChange={(e) => {
                      setCommand(e.target.value);
                      setReview(false);
                    }}
                    placeholder="Introduce el comando que quieres revisar"
                    rows={4}
                  />
                  <button
                    className="button secondary"
                    disabled={!session || !command.trim() || !!busy}
                    onClick={() => setReview(true)}
                  >
                    Revisar comando
                  </button>
                  {review && (
                    <div className="command-review">
                      <b>
                        Destino: {profile?.host} · Usuario: {profile?.username}
                      </b>
                      <pre>{command}</pre>
                      <button
                        className="button primary"
                        disabled={!!busy || !session}
                        onClick={() =>
                          void action("execute", async () => {
                            setReview(false);
                            setResult(
                              await remote!.execute(session!.id, command),
                            );
                            setAudit(await remote!.audit(plan.id));
                          })
                        }
                      >
                        Ejecutar este comando en el equipo
                      </button>
                    </div>
                  )}
                </details>
              </div>
            )}
            {view === "files" && (
              <div className="operations-files">
                <div className="sftp-toolbar">
                  <label>
                    Carpeta remota
                    <input
                      value={directory}
                      onChange={(e) => setDirectory(e.target.value)}
                    />
                  </label>
                  <button
                    className="button secondary"
                    disabled={!session || !!busy}
                    onClick={() => void action("files", () => readFiles())}
                  >
                    <RefreshCw size={15} />
                    Abrir carpeta
                  </button>
                  <button
                    className="button primary"
                    disabled={!session || !!busy}
                    onClick={() =>
                      void action("upload", async () => {
                        if (
                          await remote!.upload(
                            session!.id,
                            directory,
                            overwrite,
                          )
                        )
                          await readFiles();
                      })
                    }
                  >
                    <Upload size={15} />
                    Subir archivo
                  </button>
                </div>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                  />
                  Permitir sustituir un archivo con el mismo nombre al subir
                </label>
                <p className="help-text">
                  Hasta 50 MB por archivo. El diálogo de guardado selecciona el
                  destino local de cada descarga.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Tamaño</th>
                      <th>Modificado</th>
                      <th>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((file) => (
                      <tr key={file.name}>
                        <td>
                          {file.isDirectory ? (
                            <Folder size={14} />
                          ) : (
                            <File size={14} />
                          )}{" "}
                          {file.name}
                        </td>
                        <td>
                          {file.isDirectory
                            ? "Carpeta"
                            : `${(file.size / 1024).toFixed(1)} KB`}
                        </td>
                        <td>
                          {new Date(file.modifiedAt * 1000).toLocaleString(
                            "es-ES",
                          )}
                        </td>
                        <td>
                          {file.isDirectory ? (
                            <button
                              className="text-button"
                              disabled={!!busy}
                              onClick={() =>
                                void action("files", () =>
                                  readFiles(
                                    `${directory.replace(/\/$/, "")}/${file.name}`,
                                  ),
                                )
                              }
                            >
                              Abrir
                            </button>
                          ) : (
                            file.isFile && (
                              <button
                                className="text-button"
                                disabled={!!busy}
                                onClick={() =>
                                  void action("download", async () => {
                                    await remote!.download(
                                      session!.id,
                                      `${directory.replace(/\/$/, "")}/${file.name}`,
                                    );
                                  })
                                }
                              >
                                <Download size={14} />
                                Descargar
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!files.length && (
                  <p className="operations-empty">
                    Abre una carpeta de la sesión SSH para ver sus archivos.
                  </p>
                )}
              </div>
            )}
            {view === "history" && (
              <div className="operations-audit">
                <h3>Intervenciones del proyecto</h3>
                <p>
                  Metadatos de acciones; no se guardan las pulsaciones de
                  terminal ni las contraseñas en este historial.
                </p>
                {audit.map((event) => (
                  <div key={event.id}>
                    <CheckCircle2 size={15} />
                    <span>
                      <b>{event.action}</b>
                      <small>
                        {profiles.find((item) => item.id === event.profileId)
                          ?.label || "Equipo"}{" "}
                        · {new Date(event.at).toLocaleString("es-ES")}
                        {event.exitCode !== null
                          ? ` · Salida ${event.exitCode}`
                          : ""}
                      </small>
                    </span>
                  </div>
                ))}
                {!audit.length && <p>Aún no hay intervenciones registradas.</p>}
              </div>
            )}
            {view === "maintenance" && profile && (
              <MaintenancePanel
                key={profile.id}
                profile={profile}
                sessionId={session?.id}
              />
            )}
          </section>
          {profile && (
            <div className="connection-remove">
              {removeConfirm ? (
                <>
                  <span>
                    Se eliminará la conexión guardada y su credencial de este
                    equipo.
                  </span>
                  <button
                    className="text-button danger"
                    disabled={!!busy}
                    onClick={() =>
                      void action("remove", async () => {
                        await remote!.remove(profile.id);
                        setProfiles((previous) =>
                          previous.filter((item) => item.id !== profile.id),
                        );
                        setSessions((previous) =>
                          previous.filter(
                            (item) => item.profileId !== profile.id,
                          ),
                        );
                        setSelected(null);
                        setForm(blank());
                        setEditing(true);
                        setRemoveConfirm(false);
                      })
                    }
                  >
                    Eliminar conexión
                  </button>
                  <button
                    className="text-button"
                    onClick={() => setRemoveConfirm(false)}
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <button
                  className="text-button danger"
                  onClick={() => setRemoveConfirm(true)}
                >
                  <Trash2 size={13} />
                  Eliminar conexión guardada
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {desktopProfile && (
        <RemoteDesktop
          profile={desktopProfile}
          onClose={() => setDesktopProfile(null)}
        />
      )}
    </section>
  );
}

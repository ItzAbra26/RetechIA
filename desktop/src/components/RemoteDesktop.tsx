import { useEffect, useRef, useState } from "react";
import type { ConnectionProfile } from "../domain/operations";
import "./remote-desktop.css";
export default function RemoteDesktop({
  profile,
  onClose,
}: {
  profile: ConnectionProfile;
  onClose: () => void;
}) {
  const remote = window.retech!.remote,
    box = useRef<HTMLDivElement>(null),
    [username, setUsername] = useState(profile.username),
    [password, setPassword] = useState(""),
    [clipboard, setClipboard] = useState(false),
    [busy, setBusy] = useState(false),
    [running, setRunning] = useState(false),
    [status, setStatus] = useState("Introduce el acceso RDP de este equipo."),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const stop = remote.onEvent((e) => {
      if (e.type === "rdp" && e.profileId === profile.id)
        setStatus(
          e.message ||
            (e.state === 1
              ? "Conectado"
              : e.state === 2
                ? "Conectando…"
                : "Sesión RDP sin conexión"),
        );
    });
    return () => {
      alive.current = false;
      stop();
      void remote.stopDesktop();
    };
  }, [profile.id]);
  useEffect(() => {
    if (!running || !box.current) return;
    const update = () => {
      const r = box.current?.getBoundingClientRect();
      if (r)
        void remote
          .desktopBounds({
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            visible: document.visibilityState === "visible",
          })
          .catch((e) => {
            if (alive.current) setStatus(String(e));
          });
    };
    const observer = new ResizeObserver(update);
    observer.observe(box.current);
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", update);
    const timer = setInterval(update, 1000);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", update);
      clearInterval(timer);
    };
  }, [running]);
  async function connect() {
    setBusy(true);
    setStatus("Iniciando el control RDP de Windows…");
    try {
      await remote.startDesktop(profile.id, { username, password, clipboard });
      if (alive.current) setRunning(true);
    } catch (e) {
      if (alive.current) setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) {
        setPassword("");
        setBusy(false);
      }
    }
  }
  return (
    <div
      className="remote-desktop-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Escritorio integrado de ${profile.label}`}
    >
      <header>
        <div>
          <b>
            {profile.label} · {profile.host}:{profile.rdpPort}
          </b>
          <small>{status}</small>
        </div>
        <button className="button secondary" onClick={onClose}>
          Cerrar escritorio
        </button>
      </header>
      {!running ? (
        <div className="remote-desktop-login">
          <h3>Escritorio remoto integrado</h3>
          <p>
            El control RDP de Windows se muestra dentro de ReTech.IA. Se
            necesita el servicio RDP habilitado y una cuenta con acceso al
            equipo.
          </p>
          <label>
            Usuario RDP
            <input
              value={username}
              maxLength={150}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            Contraseña de esta sesión
            <input
              type="password"
              autoComplete="off"
              value={password}
              maxLength={4096}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="remote-desktop-check">
            <input
              type="checkbox"
              checked={clipboard}
              onChange={(e) => setClipboard(e.target.checked)}
            />
            Compartir el portapapeles
          </label>
          <p>
            La contraseña se usa para esta sesión y no se guarda en el proyecto.
            Las unidades y las impresoras locales no se redirigen.
          </p>
          <button
            className="button primary"
            disabled={busy || !username}
            onClick={() => void connect()}
          >
            {busy ? "Iniciando…" : "Conectar escritorio"}
          </button>
        </div>
      ) : (
        <>
          <div className="remote-desktop-toolbar">
            <span>Control nativo de Windows · ajustado al panel</span>
            <button
              className="button secondary"
              onClick={async () => {
                await remote.stopDesktop();
                setRunning(false);
                setStatus("Sesión RDP cerrada.");
              }}
            >
              Desconectar sesión
            </button>
          </div>
          <div className="remote-desktop-viewport" ref={box} />
        </>
      )}
    </div>
  );
}

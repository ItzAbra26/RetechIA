import { useEffect, useState } from "react";
import {
  CheckCircle2,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  Terminal,
} from "lucide-react";
import type { AISettings, CLIStatus } from "../domain/types";

export default function CLIConnection({
  settings,
  onChange,
}: {
  settings: AISettings;
  onChange: (settings: AISettings) => void;
}) {
  const [status, setStatus] = useState<CLIStatus | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function inspect() {
    if (!window.retech) return;
    setBusy(true);
    setError("");
    try {
      setStatus(
        await window.retech.inspectCLI(settings.provider, settings.cliPath),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    setStatus(null);
    setBusy(true);
    window.retech
      ?.inspectCLI(settings.provider, settings.cliPath)
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [settings.provider, settings.cliPath]);
  return (
    <section className="cli-connection" aria-label="Conexión por CLI">
      <div className="cli-intro">
        <Terminal size={20} />
        <p>
          Utiliza la CLI oficial instalada y su sesión actual. La aplicación no
          copia sus credenciales. Las consultas consumen el uso de esa cuenta,
          con sus límites.
        </p>
      </div>
      <label className="field">
        Ruta del ejecutable{" "}
        <span className="muted">Vacía para detectar automáticamente</span>
        <div className="cli-path">
          <input
            value={settings.cliPath ?? ""}
            onChange={(e) => onChange({ ...settings, cliPath: e.target.value })}
            placeholder="Detección automática"
          />
          <button
            type="button"
            className="button secondary"
            aria-label="Elegir ejecutable CLI"
            onClick={async () => {
              try {
                const file = await window.retech?.chooseCLI();
                if (file) onChange({ ...settings, cliPath: file });
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            <FolderOpen size={16} />
          </button>
        </div>
      </label>
      <div className="cli-status">
        <span>
          {busy ? (
            <LoaderCircle className="spin" size={17} />
          ) : status?.authenticated ? (
            <CheckCircle2 size={17} />
          ) : (
            <Terminal size={17} />
          )}
          <b>
            {busy
              ? "Detectando instalación…"
              : status?.installed
                ? status.version || "CLI encontrada"
                : "CLI no disponible"}
          </b>
        </span>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={inspect}
        >
          <RefreshCw size={13} />
          Detectar
        </button>
      </div>
      {status && (
        <p className="help-text">
          {status.message}
          {status.path && (
            <>
              <br />
              <code>{status.path}</code>
            </>
          )}
        </p>
      )}
      {status && !status.authenticated && (
        <p className="cli-login">
          Inicia sesión en tu terminal con{" "}
          <code>
            {settings.provider === "codex-cli"
              ? "codex login"
              : "claude auth login"}
          </code>{" "}
          y pulsa Detectar. No necesitas pegar una clave en ReTech para utilizar
          una sesión de suscripción compatible.
        </p>
      )}
      <p className="help-text">
        Modelo <code>default</code> utiliza el predeterminado de la CLI. Probar
        conexión realiza una consulta breve; Detectar solo comprueba instalación
        y sesión.
      </p>
      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
    </section>
  );
}

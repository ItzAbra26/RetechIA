import { useEffect, useState } from "react";
import {
  Clock3,
  FolderOpen,
  History,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import type { Plan, ProjectRevision, ProjectSummary } from "../domain/types";
import { validatePlan } from "../domain/schema";
export default function ProjectLibrary({
  current,
  onOpen,
  onError,
}: {
  current: Plan;
  onOpen: (plan: Plan) => void;
  onError: (message: string) => void;
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]),
    [selected, setSelected] = useState(current.id),
    [revisions, setRevisions] = useState<ProjectRevision[]>([]),
    [busy, setBusy] = useState(true),
    [loading, setLoading] = useState(false);
  async function refresh() {
    setBusy(true);
    try {
      setProjects((await window.retech?.listProjects()) ?? []);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    let alive = true;
    setRevisions([]);
    if (selected)
      window.retech
        ?.listRevisions(selected)
        .then((r) => {
          if (alive) setRevisions(r);
        })
        .catch((e) => onError(String(e)));
    return () => {
      alive = false;
    };
  }, [selected]);
  async function open(id: string, revisionId?: string) {
    setLoading(true);
    try {
      if (!window.retech)
        throw new Error(
          "La biblioteca está disponible en la aplicación de escritorio.",
        );
      const project = revisionId
        ? await window.retech.restoreRevision(id, revisionId)
        : await window.retech.loadWorkspaceProject(id);
      onOpen(validatePlan(project));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="library-content">
      <div className="library-heading">
        <p>
          Proyectos guardados automáticamente en este equipo. Las revisiones
          permiten recuperar estados anteriores.
        </p>
        <button className="button secondary" disabled={busy} onClick={refresh}>
          <RefreshCw size={14} />
          Actualizar
        </button>
      </div>
      <div className="library-layout">
        <div className="library-projects">
          {busy ? (
            <div className="empty-state">
              <LoaderCircle size={24} className="spin" />
              <p>Cargando proyectos…</p>
            </div>
          ) : (
            projects.map((p) => (
              <button
                key={p.id}
                className={`library-project ${selected === p.id ? "selected" : ""}`}
                onClick={() => setSelected(p.id)}
              >
                <div className="library-project-icon">
                  <FolderOpen size={20} />
                </div>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.floors} plantas · {p.devices} equipos
                  </small>
                  <small>
                    {new Intl.DateTimeFormat("es-ES", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(p.updatedAt))}
                  </small>
                </span>
                {p.id === current.id && <i>Actual</i>}
              </button>
            ))
          )}
          {!busy && !projects.length && (
            <div className="empty-state">
              <FolderOpen size={28} />
              <h3>Tu biblioteca está empezando</h3>
              <p>
                Los proyectos aparecen tras el primer guardado automático.
                También puedes abrir un archivo con el botón de carpeta.
              </p>
            </div>
          )}
        </div>
        <aside className="library-revisions">
          <div className="library-revision-heading">
            <History size={17} />
            <h3>Revisiones locales</h3>
          </div>
          <button
            className="button primary"
            disabled={!projects.some((p) => p.id === selected) || loading}
            onClick={() => open(selected)}
          >
            <FolderOpen size={15} />
            Abrir estado actual
          </button>
          <p className="help-text">
            Restaurar abre una copia del estado seleccionado y conserva el
            historial local disponible.
          </p>
          {revisions.map((r) => (
            <button
              className="revision-item"
              key={r.id}
              disabled={loading}
              onClick={() => open(selected, r.id)}
            >
              <Clock3 size={15} />
              <span>
                <b>
                  {new Intl.DateTimeFormat("es-ES", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(r.createdAt))}
                </b>
                <small>{r.name}</small>
              </span>
            </button>
          ))}
          {!revisions.length && (
            <p className="small-note">
              Todavía no hay revisiones archivadas para este proyecto.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

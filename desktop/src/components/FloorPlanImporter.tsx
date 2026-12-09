import { useEffect, useRef, useState } from "react";
import { FileImage, FileUp, LoaderCircle, Plus, Trash2 } from "lucide-react";
import type { PlanDraft } from "../services/floorPlans";
import {
  loadPlanFile,
  rasterizePage,
  validatePlanAttachments,
} from "../services/floorPlans";

export default function FloorPlanImporter({
  drafts,
  floors,
  onChange,
  onBusy,
  usage = "generation",
}: {
  drafts: PlanDraft[];
  floors: number;
  onChange: (drafts: PlanDraft[]) => void;
  onBusy: (busy: boolean) => void;
  usage?: "generation" | "reference";
}) {
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  function start() {
    setBusy(true);
    onBusy(true);
    setError("");
  }
  function finish() {
    if (alive.current) {
      setBusy(false);
      onBusy(false);
    }
  }
  async function add(files: File[]) {
    if (busy || !files.length) return;
    if (drafts.length + files.length > 6) {
      setError("Puedes adjuntar hasta seis planos, uno por planta.");
      return;
    }
    start();
    let next = [...drafts];
    try {
      for (const file of files) {
        const used = new Set(next.map((d) => d.attachment.floor));
        const floor = Array.from({ length: floors }, (_, i) => i).find(
          (i) => !used.has(i),
        );
        if (floor === undefined)
          throw new Error(
            "Ya hay un plano por planta. Aumenta las plantas del edificio o retira uno antes de añadir otro.",
          );
        const draft = await loadPlanFile(file, floor);
        if (!alive.current) {
          await draft.source.pdf?.loadingTask.destroy();
          return;
        }
        try {
          validatePlanAttachments(
            [...next, draft].map((d) => d.attachment),
            floors,
          );
        } catch (error) {
          await draft.source.pdf?.loadingTask.destroy();
          throw error;
        }
        next = [...next, draft];
        onChange(next);
      }
    } catch (error) {
      if (alive.current)
        setError(error instanceof Error ? error.message : String(error));
    } finally {
      finish();
    }
  }
  async function changePage(index: number, page: number, extra = false) {
    const item = drafts[index];
    if (busy) return;
    const freeFloor = Array.from({ length: floors }, (_, i) => i).find(
      (i) => !drafts.some((d) => d.attachment.floor === i),
    );
    if (extra && (freeFloor === undefined || drafts.length >= 6)) {
      setError(
        "No quedan plantas libres. Añade una planta al edificio o retira un plano.",
      );
      return;
    }
    start();
    try {
      const nextItem = await rasterizePage(
        item.source,
        page,
        extra ? freeFloor! : item.attachment.floor,
        extra ? undefined : item.attachment,
      );
      if (!alive.current) return;
      const next = extra
        ? [...drafts, nextItem]
        : drafts.map((d, i) => (i === index ? nextItem : d));
      validatePlanAttachments(
        next.map((d) => d.attachment),
        floors,
      );
      onChange(next);
    } catch (error) {
      if (alive.current)
        setError(error instanceof Error ? error.message : String(error));
    } finally {
      finish();
    }
  }
  return (
    <section className="plan-importer" aria-label="Planos del edificio">
      <div className="plan-import-heading">
        <div>
          <h3>
            <FileImage size={17} />
            Partir de un plano real
          </h3>
          <p>Opcional · PDF, PNG o JPG · un plano por planta</p>
        </div>
        <span className="tag">
          {drafts.length} / {floors}
        </span>
      </div>
      <div
        data-testid="floor-plan-dropzone"
        className={`plan-dropzone ${drag ? "drag" : ""} ${busy ? "busy" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void add([...e.dataTransfer.files]);
        }}
      >
        <FileUp size={23} />
        <div>
          <b>{busy ? "Preparando el plano…" : "Arrastra tus planos aquí"}</b>
          <span>
            Hasta 20 MB por archivo. Los PDF se convierten en imágenes dentro de
            la app.
          </span>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy || drafts.length >= Math.min(6, floors)}
          onClick={() => input.current?.click()}
        >
          {busy ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <Plus size={15} />
          )}
          Elegir archivo
        </button>
        <input
          ref={input}
          id="floor-plan-input"
          type="file"
          aria-label="Subir planos"
          accept=".pdf,.png,.jpg,.jpeg"
          multiple
          hidden
          disabled={busy}
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>
      {drafts.map((item, index) => {
        const a = item.attachment;
        return (
          <article
            className="plan-card"
            key={a.id}
            data-testid="floor-plan-card"
          >
            <div className="plan-thumbnail">
              <img
                alt={`Plano ${a.name}`}
                src={`data:${a.mimeType};base64,${a.data}`}
              />
            </div>
            <div className="plan-card-info">
              <div className="plan-card-title">
                <b>{a.name}</b>
                <button
                  type="button"
                  className="icon-button"
                  disabled={busy}
                  aria-label={`Quitar plano ${a.name}`}
                  onClick={() => {
                    const next = drafts.filter((_, i) => i !== index);
                    onChange(next);
                    if (!next.some((d) => d.source === item.source))
                      void item.source.pdf?.loadingTask.destroy();
                    setError("");
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="plan-card-fields">
                <label className="field">
                  Planta
                  <select
                    aria-label={`Planta del plano ${a.name}`}
                    disabled={busy}
                    value={a.floor}
                    onChange={(e) =>
                      onChange(
                        drafts.map((d, i) =>
                          i === index
                            ? {
                                ...d,
                                attachment: {
                                  ...a,
                                  floor: Number(e.target.value),
                                },
                              }
                            : d,
                        ),
                      )
                    }
                  >
                    {a.floor >= floors && (
                      <option value={a.floor}>Planta fuera del edificio</option>
                    )}
                    {Array.from({ length: floors }, (_, f) => (
                      <option key={f} value={f}>
                        {f === 0 ? "Planta baja" : `Planta ${f + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
                {item.source.pdf && (
                  <label className="field">
                    Página PDF
                    <select
                      aria-label={`Página de ${a.name}`}
                      disabled={busy}
                      value={a.page}
                      onChange={(e) =>
                        void changePage(index, Number(e.target.value))
                      }
                    >
                      {Array.from({ length: item.pageCount }, (_, p) => (
                        <option key={p} value={p + 1}>
                          {p + 1} / {item.pageCount}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <span className="plan-resolution">
                  {a.width} × {a.height} px
                </span>
              </div>
              <label className="field plan-reference">
                Referencia de escala o lectura
                <input
                  aria-label={`Referencia de escala de ${a.name}`}
                  disabled={busy}
                  maxLength={500}
                  value={a.reference}
                  placeholder="Ej.: la fachada norte mide 32 m; entrada abajo."
                  onChange={(e) =>
                    onChange(
                      drafts.map((d, i) =>
                        i === index
                          ? {
                              ...d,
                              attachment: { ...a, reference: e.target.value },
                            }
                          : d,
                      ),
                    )
                  }
                />
              </label>
              {item.source.pdf && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy || drafts.length >= Math.min(6, floors)}
                  onClick={() =>
                    void changePage(
                      index,
                      Math.min(item.pageCount, (a.page ?? 1) + 1),
                      true,
                    )
                  }
                >
                  <Plus size={13} />
                  Añadir otra página
                </button>
              )}
            </div>
          </article>
        );
      })}
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      <p className="plan-import-note">
        {usage === "reference"
          ? "La referencia se guarda en este equipo y se ajusta al ancho y fondo del edificio para compararla con el modelo. Vincularla no envía imágenes a la IA. Comprueba márgenes, escala y orientación del dibujo."
          : "Indica el ancho y fondo reales arriba; las cotas y referencias ayudan a interpretar la escala. Al generar, las imágenes se enviarán a tu proveedor: necesitas un modelo con visión. El resultado es una aproximación con habitaciones rectangulares, no una importación CAD/BIM exacta."}
      </p>
    </section>
  );
}

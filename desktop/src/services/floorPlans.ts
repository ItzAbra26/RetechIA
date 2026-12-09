import type { FloorPlanAttachment } from "../domain/types";

export const MAX_PLAN_BYTES = 2_000_000;
export const MAX_PLAN_TOTAL_BYTES = 8_000_000;
export const MAX_SOURCE_BYTES = 20_000_000;
const MAX_SIDE = 2400;
const MAX_PIXELS = 4_000_000;

type PDFDocument = import("pdfjs-dist").PDFDocumentProxy;
export interface PlanSource {
  id: string;
  name: string;
  pdf?: PDFDocument;
  image?: FloorPlanAttachment;
}
export interface PlanDraft {
  attachment: FloorPlanAttachment;
  source: PlanSource;
  pageCount: number;
}

function dimensions(width: number, height: number) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 64 ||
    height < 64
  )
    throw new Error("El plano debe medir al menos 64 × 64 píxeles.");
  if (width * height > 100_000_000)
    throw new Error(
      "La imagen es demasiado grande para procesarla. Reduce su resolución.",
    );
  const scale = Math.min(
    1,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height)),
  );
  return {
    width: Math.floor(width * scale),
    height: Math.floor(height * scale),
    scale,
  };
}

function encodeCanvas(
  canvas: HTMLCanvasElement,
): Pick<FloorPlanAttachment, "data" | "mimeType" | "width" | "height"> {
  let uri = canvas.toDataURL("image/png");
  let mimeType: FloorPlanAttachment["mimeType"] = "image/png";
  if (Math.ceil((uri.split(",")[1].length * 3) / 4) > MAX_PLAN_BYTES) {
    uri = canvas.toDataURL("image/jpeg", 0.88);
    mimeType = "image/jpeg";
  }
  const data = uri.split(",")[1];
  if (!data || Math.ceil((data.length * 3) / 4) > MAX_PLAN_BYTES)
    throw new Error(
      "El plano sigue superando 2 MB tras optimizarlo. Reduce la resolución o recorta los márgenes.",
    );
  return { data, mimeType, width: canvas.width, height: canvas.height };
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("No se pudo preparar la vista previa del plano.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

async function decodeImage(
  file: File,
): Promise<
  Pick<FloorPlanAttachment, "data" | "mimeType" | "width" | "height">
> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = dimensions(image.naturalWidth, image.naturalHeight);
    const { canvas, context } = makeCanvas(size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);
    return encodeCanvas(canvas);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes("plano") ||
        error.message.includes("resolución") ||
        error.message.includes("MB"))
    )
      throw error;
    throw new Error(
      "No se pudo leer la imagen. Selecciona un PNG o JPG válido.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function rasterizePage(
  source: PlanSource,
  page: number,
  floor: number,
  previous?: FloorPlanAttachment,
): Promise<PlanDraft> {
  if (!source.pdf) {
    if (!source.image)
      throw new Error(
        "El plano original ya no está disponible. Vuelve a adjuntarlo.",
      );
    return {
      source,
      pageCount: 1,
      attachment: { ...source.image, ...previous, floor },
    };
  }
  if (!Number.isInteger(page) || page < 1 || page > source.pdf.numPages)
    throw new Error("La página seleccionada no existe.");
  const pdfPage = await source.pdf.getPage(page);
  const base = pdfPage.getViewport({ scale: 1 });
  const size = dimensions(base.width * 2, base.height * 2);
  const viewport = pdfPage.getViewport({ scale: 2 * size.scale });
  const { canvas, context } = makeCanvas(size.width, size.height);
  await pdfPage.render({
    canvas,
    canvasContext: context,
    viewport,
    background: "#ffffff",
  }).promise;
  const encoded = encodeCanvas(canvas);
  pdfPage.cleanup();
  return {
    source,
    pageCount: source.pdf.numPages,
    attachment: {
      id: previous?.id ?? crypto.randomUUID(),
      name: source.name,
      floor,
      reference: previous?.reference ?? "",
      page,
      ...encoded,
    },
  };
}

export async function loadPlanFile(
  file: File,
  floor: number,
): Promise<PlanDraft> {
  if (file.size > MAX_SOURCE_BYTES)
    throw new Error(
      "El archivo supera 20 MB. Divide el PDF o reduce la imagen.",
    );
  const name = file.name.replace(/[\\/\x00-\x1f\x7f]/g, "_").slice(0, 200);
  if (!name || !/\.(pdf|png|jpe?g)$/i.test(name))
    throw new Error("Formato no admitido. Utiliza PDF, PNG o JPG.");
  if (/\.pdf$/i.test(name)) {
    const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
    const { default: workerUrl } = await import(
      "pdfjs-dist/build/pdf.worker.min.mjs?url"
    );
    GlobalWorkerOptions.workerSrc = workerUrl;
    const data = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(data.subarray(0, 1024)).indexOf("%PDF-") < 0)
      throw new Error("El archivo no contiene un PDF válido.");
    const task = getDocument({
      data,
      useSystemFonts: true,
      stopAtErrors: true,
      cMapUrl: new URL("pdf-assets/cmaps/", document.baseURI).href,
      cMapPacked: true,
      standardFontDataUrl: new URL(
        "pdf-assets/standard_fonts/",
        document.baseURI,
      ).href,
      wasmUrl: new URL("pdf-assets/wasm/", document.baseURI).href,
    });
    let pdf: PDFDocument;
    try {
      pdf = await task.promise;
    } catch (error) {
      await task.destroy();
      throw new Error(
        error instanceof Error && error.name === "PasswordException"
          ? "El PDF tiene contraseña. Adjunta una copia desbloqueada."
          : "No se pudo leer el PDF. Revisa que no esté dañado.",
      );
    }
    if (pdf.numPages > 1000) {
      await pdf.loadingTask.destroy();
      throw new Error(
        "El PDF supera 1000 páginas. Exporta solo las plantas necesarias.",
      );
    }
    const source = { id: crypto.randomUUID(), name, pdf };
    try {
      return await rasterizePage(source, 1, floor);
    } catch (error) {
      await pdf.loadingTask.destroy();
      throw error;
    }
  }
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png =
    bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!png && !jpeg)
    throw new Error("El archivo no contiene una imagen PNG o JPG válida.");
  const encoded = await decodeImage(file);
  const attachment: FloorPlanAttachment = {
    id: crypto.randomUUID(),
    name,
    floor,
    reference: "",
    ...encoded,
  };
  return {
    source: { id: crypto.randomUUID(), name, image: attachment },
    attachment,
    pageCount: 1,
  };
}

export function validatePlanAttachments(
  attachments: FloorPlanAttachment[],
  floors: number,
): FloorPlanAttachment[] {
  if (attachments.length > 6)
    throw new Error("Puedes adjuntar hasta seis planos, uno por planta.");
  if (new Set(attachments.map((a) => a.floor)).size !== attachments.length)
    throw new Error(
      "Asigna cada plano a una planta distinta. Solo se admite un plano por planta.",
    );
  if (attachments.some((a) => a.floor < 0 || a.floor >= floors))
    throw new Error(
      "Hay un plano asignado a una planta que no existe. Ajusta las plantas del edificio o retira ese plano.",
    );
  if (
    attachments.reduce(
      (sum, a) => sum + Math.ceil((a.data.length * 3) / 4),
      0,
    ) > MAX_PLAN_TOTAL_BYTES
  )
    throw new Error(
      "Los planos suman más de 8 MB. Reduce la resolución o importa menos plantas.",
    );
  return attachments;
}

export async function disposePlanSources(drafts: PlanDraft[]) {
  const documents = new Set(drafts.map((d) => d.source.pdf).filter(Boolean));
  await Promise.allSettled(
    [...documents].map((pdf) => pdf!.loadingTask.destroy()),
  );
}

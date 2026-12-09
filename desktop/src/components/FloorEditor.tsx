import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, PointerEvent } from "react";
import {
  Cable,
  Check,
  Crosshair,
  Hand,
  Layers3,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  Move,
  Pencil,
  Plus,
  RotateCcw,
  Ruler,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Device, Plan, Room, RoomType } from "../domain/types";
import {
  addRoom,
  moveDevice,
  removeRoom,
  resetProjectEdits,
  updateCableRoute,
  updateRoom,
  updateRoomBoundary,
  rebuildDesign,
} from "../domain/edits";
import { mapBoundary, roomContains, roomPath } from "../domain/geometry";
import RoomBoundaryEditor from "./RoomBoundaryEditor";
import ReferenceAlignment from "./ReferenceAlignment";
import ArchitecturePanel from "./ArchitecturePanel";
import CADImporter, { CADOverlay } from "./CADImporter";
import ArchitectureOverlay from "./ArchitectureOverlay";
import { floorElevation } from "../domain/architecture";
import { referenceTransform } from "../domain/reference";
import { validateFloorPlanReferences } from "../domain/schema";
import { resolveLinkPath } from "../domain/routes";
import "./floor-editor.css";

export interface FloorEditorProps {
  plan: Plan;
  floor: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (plan: Plan, label?: string) => void;
  onError: (message: string) => void;
  background?: { data: string; mimeType: "image/png" | "image/jpeg" } | null;
}
type Point = { x: number; z: number };
type ViewBox = { x: number; z: number; width: number; depth: number };
type Tool = "select" | "devices" | "rooms" | "measure" | "cables" | "pan";
type Drag =
  | {
      kind: "device" | "room";
      id: string;
      start: Point;
      origin: Point;
      position: Point;
    }
  | { kind: "draw"; start: Point; position: Point }
  | { kind: "pan"; start: Point; origin: ViewBox };
type RoomFields = {
  name: string;
  type: RoomType;
  x: number;
  z: number;
  width: number;
  depth: number;
};
const TYPE_LABELS: Record<Device["type"], string> = {
  computer: "Ordenador",
  server: "Servidor",
  rack: "Rack",
  switch: "Switch",
  router: "Router",
  firewall: "Firewall",
  ap: "Punto Wi-Fi",
  printer: "Impresora",
};
const ROOM_LABELS: Record<RoomType, string> = {
  office: "Zona de trabajo",
  server: "Sala técnica",
  meeting: "Sala de reuniones",
  reception: "Recepción",
  utility: "Sala auxiliar",
};
const DEVICE_COLORS: Record<Device["type"], string> = {
  computer: "#5275d9",
  server: "#344e78",
  rack: "#71849d",
  switch: "#119cae",
  router: "#765ad4",
  firewall: "#b17c28",
  ap: "#249c7d",
  printer: "#70849d",
};
const ROOM_FILLS: Record<RoomType, string> = {
  office: "#edf3fc",
  server: "#e4edfb",
  meeting: "#edf5f2",
  reception: "#f7f3eb",
  utility: "#eef1f5",
};
const TOOLS: { id: Tool; label: string; icon: typeof MousePointer2 }[] = [
  { id: "select", label: "Seleccionar", icon: MousePointer2 },
  { id: "devices", label: "Equipos", icon: Monitor },
  { id: "rooms", label: "Salas", icon: Layers3 },
  { id: "cables", label: "Cables", icon: Cable },
  { id: "measure", label: "Medir", icon: Ruler },
  { id: "pan", label: "Mover vista", icon: Hand },
];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (n: number) => Math.round(n * 1000) / 1000;
const textError = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
function initialView(plan: Plan): ViewBox {
  return {
    x: -2.5,
    z: -2.5,
    width: plan.brief.width + 5,
    depth: plan.brief.depth + 5,
  };
}
function roomFields(room: Room): RoomFields {
  return {
    name: room.name,
    type: room.type,
    x: round(room.x),
    z: round(room.z),
    width: round(room.width),
    depth: round(room.depth),
  };
}
function inside(point: Point, room: Room) {
  return roomContains(room, point.x, point.z);
}
function orthogonal(last: Point, next: Point): Point[] {
  const result: Point[] = [];
  if (Math.abs(last.x - next.x) > 0.001) result.push({ x: next.x, z: last.z });
  if (Math.abs(last.z - next.z) > 0.001) result.push({ x: next.x, z: next.z });
  return result;
}

export default function FloorEditor({
  plan,
  floor,
  selectedId,
  onSelect,
  onChange,
  onError,
  background = null,
}: FloorEditorProps) {
  const svg = useRef<SVGSVGElement>(null),
    viewport = useRef<HTMLDivElement>(null);
  const editorRoot = useRef<HTMLElement>(null),
    expandButton = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const idPrefix = useId().replace(/:/g, "");
  const [tool, setTool] = useState<Tool>("select");
  const [snap, setSnap] = useState(true);
  const [view, setView] = useState<ViewBox>(() => initialView(plan));
  const viewRef = useRef(view);
  viewRef.current = view;
  const [size, setSize] = useState({ width: 900, height: 620 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const [pointer, setPointer] = useState<Point | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [measurement, setMeasurement] = useState<Point[]>([]);
  const [selectedWall, setSelectedWall] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [newRoomType, setNewRoomType] = useState<"meeting" | "utility">(
    "meeting",
  );
  const [routeDrawing, setRouteDrawing] = useState(false);
  const [routeDraft, setRouteDraft] = useState<Point[]>([]);
  const [showBackground, setShowBackground] = useState(true);
  const [backgroundOpacity, setBackgroundOpacity] = useState(0.35);
  const [showLabels, setShowLabels] = useState(true);
  const [showCables, setShowCables] = useState(true);
  const [status, setStatus] = useState("");
  const [deviceFields, setDeviceFields] = useState({ x: 0, z: 0, roomId: "" });
  const [fields, setFields] = useState<RoomFields>({
    name: "",
    type: "meeting",
    x: 0,
    z: 0,
    width: 3,
    depth: 3,
  });

  const rooms = useMemo(
    () => plan.design.rooms.filter((room) => room.floor === floor),
    [plan.design.rooms, floor],
  );
  const devices = useMemo(
    () => plan.devices.filter((device) => device.floor === floor),
    [plan.devices, floor],
  );
  const device = devices.find((item) => item.id === selectedId) ?? null;
  const room = rooms.find((item) => item.id === roomId) ?? null;
  const reference = plan.floorPlanReferences?.find(
    (item) => item.floor === floor,
  );
  const backgroundTransform = reference
    ? referenceTransform(reference, plan.brief)
    : {
        x: 0,
        z: 0,
        width: plan.brief.width,
        depth: plan.brief.depth,
        rotation: 0,
      };
  const links = useMemo(() => {
    const ids = new Set(devices.map((item) => item.id));
    return plan.links.filter((link) => ids.has(link.from) || ids.has(link.to));
  }, [plan.links, devices]);
  const activeLink = links.find((link) => link.id === linkId) ?? null;
  const deviceMap = useMemo(
    () => new Map(plan.devices.map((item) => [item.id, item])),
    [plan.devices],
  );
  const linkedDevices = device
    ? links.filter((link) => link.from === device.id || link.to === device.id)
    : [];
  const linkReadonly = activeLink
    ? deviceMap.get(activeLink.from)?.floor !==
      deviceMap.get(activeLink.to)?.floor
    : false;
  const ppm = Math.max(
    1,
    Math.min(size.width / view.width, size.height / view.depth),
  );
  const font = 11 / ppm;
  const snapPoint = (point: Point) => ({
    x: snap ? Math.round(point.x * 4) / 4 : round(point.x),
    z: snap ? Math.round(point.z * 4) / 4 : round(point.z),
  });

  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const root = editorRoot.current;
    if (!expanded || !root) return;
    const siblings: { element: HTMLElement; inert: boolean }[] = [];
    let branch: HTMLElement = root;
    while (branch.parentElement) {
      const parent = branch.parentElement;
      for (const sibling of parent.children) {
        if (
          sibling instanceof HTMLElement &&
          sibling !== branch &&
          !["SCRIPT", "STYLE", "LINK"].includes(sibling.tagName)
        ) {
          siblings.push({ element: sibling, inert: sibling.inert });
          sibling.inert = true;
        }
      }
      if (parent === document.body) break;
      branch = parent;
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const button = expandButton.current;
    button?.focus({ preventScroll: true });
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        setDrawing(false);
        setRouteDrawing(false);
        setDrag(null);
      } else if (event.key === "Tab") {
        const focusable = [
          ...root.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])',
          ),
        ].filter(
          (element) =>
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility !== "hidden",
        );
        const first = focusable[0],
          last = focusable.at(-1);
        if (!first || !last) return;
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      siblings.forEach(({ element, inert }) => {
        element.inert = inert;
      });
      document.body.style.overflow = overflow;
      if (button?.isConnected) button.focus({ preventScroll: true });
    };
  }, [expanded]);
  useEffect(() => {
    setView(initialView(plan));
    setRoomId(null);
    setLinkId(null);
    setDrag(null);
    setMeasurement([]);
    setDrawing(false);
    setRouteDrawing(false);
    setRouteDraft([]);
  }, [plan.id, floor, plan.brief.width, plan.brief.depth]);
  useEffect(() => {
    if (selectedId) {
      setRoomId(null);
      setLinkId(null);
    }
  }, [selectedId]);
  useEffect(() => {
    if (device)
      setDeviceFields({
        x: round(device.x),
        z: round(device.z),
        roomId: device.roomId,
      });
  }, [device?.id, device?.x, device?.z, device?.roomId]);
  useEffect(() => {
    if (room) setFields(roomFields(room));
  }, [
    room?.id,
    room?.name,
    room?.type,
    room?.x,
    room?.z,
    room?.width,
    room?.depth,
  ]);

  function pointAt(clientX: number, clientY: number): Point {
    const transform = svg.current?.getScreenCTM();
    if (!transform) return { x: 0, z: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(
      transform.inverse(),
    );
    return { x: point.x, z: point.y };
  }
  function zoom(factor: number, anchor?: Point) {
    setView((old) => {
      const center = anchor ?? {
        x: old.x + old.width / 2,
        z: old.z + old.depth / 2,
      };
      const width = Math.max(
        4,
        Math.min(plan.brief.width * 5, old.width * factor),
      );
      const scale = width / old.width;
      return {
        x: center.x - (center.x - old.x) * scale,
        z: center.z - (center.z - old.z) * scale,
        width,
        depth: old.depth * scale,
      };
    });
  }
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(
        Math.exp(Math.max(-150, Math.min(150, event.deltaY)) * 0.002),
        pointAt(event.clientX, event.clientY),
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [plan.brief.width]);

  function commit(change: () => Plan, label: string) {
    try {
      const next = change();
      onChange(next, label);
      setStatus(label);
      return true;
    } catch (error) {
      const message = textError(error);
      onError(message);
      setStatus(message);
      return false;
    }
  }
  function chooseDevice(id: string | null) {
    const current = devices.find((item) => item.id === id);
    if (current)
      setDeviceFields({
        x: round(current.x),
        z: round(current.z),
        roomId: current.roomId,
      });
    onSelect(id);
    setRoomId(null);
    setLinkId(null);
    setRouteDrawing(false);
    setDrawing(false);
  }
  function chooseRoom(id: string | null) {
    const current = rooms.find((item) => item.id === id);
    if (current) setFields(roomFields(current));
    onSelect(null);
    setRoomId(id);
    setLinkId(null);
    setRouteDrawing(false);
  }
  function chooseLink(id: string | null) {
    onSelect(null);
    setRoomId(null);
    setLinkId(id);
    setRouteDrawing(false);
    setRouteDraft([]);
    setTool("cables");
  }
  function changeTool(next: Tool) {
    setTool(next);
    setDrawing(false);
    setRouteDrawing(false);
    setDrag(null);
    if (next === "measure") setMeasurement([]);
  }
  function capture(event: PointerEvent<SVGElement>) {
    svg.current?.setPointerCapture(event.pointerId);
  }
  function startDevice(event: PointerEvent<SVGGElement>, item: Device) {
    if (
      event.button !== 0 ||
      tool === "pan" ||
      tool === "measure" ||
      routeDrawing ||
      drawing
    )
      return;
    if (tool === "rooms") return;
    event.stopPropagation();
    chooseDevice(item.id);
    setDrag({
      kind: "device",
      id: item.id,
      start: pointAt(event.clientX, event.clientY),
      origin: { x: item.x, z: item.z },
      position: { x: item.x, z: item.z },
    });
    capture(event);
  }
  function startRoom(event: PointerEvent<SVGGElement>, item: Room) {
    if (
      event.button !== 0 ||
      tool === "pan" ||
      tool === "measure" ||
      tool === "devices" ||
      tool === "cables" ||
      drawing
    )
      return;
    event.stopPropagation();
    chooseRoom(item.id);
    setDrag({
      kind: "room",
      id: item.id,
      start: pointAt(event.clientX, event.clientY),
      origin: { x: item.x, z: item.z },
      position: { x: item.x, z: item.z },
    });
    capture(event);
  }
  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    const point = pointAt(event.clientX, event.clientY);
    if (tool === "measure" && event.button === 0) {
      setMeasurement((old) =>
        old.length === 1 ? [old[0], snapPoint(point)] : [snapPoint(point)],
      );
      return;
    }
    if (routeDrawing && activeLink && event.button === 0) {
      const last = routeDraft.at(-1) ?? deviceMap.get(activeLink.from)!;
      setRouteDraft((old) => [...old, ...orthogonal(last, snapPoint(point))]);
      return;
    }
    if (drawing && event.button === 0) {
      const start = snapPoint(point);
      setDrag({ kind: "draw", start, position: start });
      capture(event);
      return;
    }
    if (event.button === 0 || event.button === 1 || event.button === 2) {
      setDrag({
        kind: "pan",
        start: { x: event.clientX, z: event.clientY },
        origin: viewRef.current,
      });
      capture(event);
    }
  }
  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const raw = pointAt(event.clientX, event.clientY);
    setPointer(snapPoint(raw));
    const current = dragRef.current;
    if (!current) return;
    if (current.kind === "pan") {
      const dx = (event.clientX - current.start.x) / ppm,
        dz = (event.clientY - current.start.z) / ppm;
      setView({
        ...current.origin,
        x: current.origin.x - dx,
        z: current.origin.z - dz,
      });
    } else if (current.kind === "draw")
      setDrag({ ...current, position: snapPoint(raw) });
    else
      setDrag({
        ...current,
        position: snapPoint({
          x: current.origin.x + raw.x - current.start.x,
          z: current.origin.z + raw.z - current.start.z,
        }),
      });
  }
  function pointerUp(event: PointerEvent<SVGSVGElement>) {
    const current = dragRef.current;
    setDrag(null);
    if (svg.current?.hasPointerCapture(event.pointerId))
      svg.current.releasePointerCapture(event.pointerId);
    if (!current || current.kind === "pan") return;
    if (current.kind === "draw") {
      const x = Math.min(current.start.x, current.position.x),
        z = Math.min(current.start.z, current.position.z);
      const width = Math.abs(current.position.x - current.start.x),
        depth = Math.abs(current.position.z - current.start.z);
      if (width < 2.5 || depth < 2.5) {
        onError("Dibuja una sala de al menos 2,5 × 2,5 m.");
        return;
      }
      const added: Room = {
        id: crypto.randomUUID(),
        name: ROOM_LABELS[newRoomType],
        type: newRoomType,
        floor,
        x,
        z,
        width,
        depth,
      };
      if (commit(() => addRoom(plan, added), `Añadir ${added.name}`)) {
        setDrawing(false);
        chooseRoom(added.id);
      }
      return;
    }
    if (distance(current.origin, current.position) < 0.001) return;
    if (current.kind === "device") {
      const destination = rooms.find((item) => inside(current.position, item));
      commit(
        () =>
          moveDevice(
            plan,
            current.id,
            current.position.x,
            current.position.z,
            destination?.id,
          ),
        "Mover equipo",
      );
    } else
      commit(
        () => updateRoom(plan, current.id, current.position),
        "Mover sala",
      );
  }
  function keyboardMove(
    event: KeyboardEvent<SVGGElement>,
    item: Device | Room,
    kind: "device" | "room",
  ) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      kind === "device" ? chooseDevice(item.id) : chooseRoom(item.id);
      return;
    }
    const direction = (
      {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      } as Record<string, number[]>
    )[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : snap ? 0.25 : 0.1;
    const x = round(item.x + direction[0] * step),
      z = round(item.z + direction[1] * step);
    if (kind === "device")
      commit(() => moveDevice(plan, item.id, x, z), "Mover equipo con teclado");
    else
      commit(
        () => updateRoom(plan, item.id, { x, z }),
        "Mover sala con teclado",
      );
  }
  function addFreeRoom() {
    const width = 3,
      depth = 3;
    for (let z = 0.25; z <= plan.brief.depth - depth; z += 0.5)
      for (let x = 0.25; x <= plan.brief.width - width; x += 0.5) {
        if (
          rooms.some(
            (item) =>
              x < item.x + item.width &&
              x + width > item.x &&
              z < item.z + item.depth &&
              z + depth > item.z,
          )
        )
          continue;
        const added: Room = {
          id: crypto.randomUUID(),
          name: ROOM_LABELS[newRoomType],
          type: newRoomType,
          floor,
          x,
          z,
          width,
          depth,
        };
        if (commit(() => addRoom(plan, added), `Añadir ${added.name}`))
          chooseRoom(added.id);
        return;
      }
    onError(
      "No queda un espacio libre de 3 × 3 m. Ajusta una sala existente o dibuja otra ubicación válida.",
    );
  }
  function saveDevice(event: FormEvent) {
    event.preventDefault();
    if (device)
      commit(
        () =>
          moveDevice(
            plan,
            device.id,
            deviceFields.x,
            deviceFields.z,
            deviceFields.roomId,
          ),
        `Colocar ${device.label}`,
      );
  }
  function saveRoom(event: FormEvent) {
    event.preventDefault();
    if (room)
      commit(() => updateRoom(plan, room.id, fields), `Editar ${room.name}`);
  }
  function saveRoute() {
    if (!activeLink) return;
    const via: [number, number, number][] = routeDraft.map((point) => [
      point.x,
      floorElevation(plan, floor) + 1.65,
      point.z,
    ]);
    if (
      commit(
        () => updateCableRoute(plan, activeLink.id, via),
        "Editar ruta de cable",
      )
    ) {
      setRouteDrawing(false);
      setRouteDraft([]);
    }
  }

  const previewPlan = useMemo(() => {
    if (!drag || (drag.kind !== "device" && drag.kind !== "room")) return plan;
    const current = drag;
    const dx = current.position.x - current.origin.x,
      dz = current.position.z - current.origin.z;
    return {
      ...plan,
      devices: plan.devices.map((item) =>
        (
          current.kind === "device"
            ? item.id === current.id
            : item.roomId === current.id
        )
          ? { ...item, x: item.x + dx, z: item.z + dz }
          : item,
      ),
    };
  }, [plan, drag]);
  const drawnLinks = useMemo(
    () =>
      links.map((link) => ({
        link,
        path: resolveLinkPath(previewPlan, link).filter(
          (point) =>
            point[1] >= floorElevation(plan, floor) &&
            point[1] <= floorElevation(plan, floor + 1),
        ),
      })),
    [previewPlan, links, floor],
  );
  const activePath = activeLink ? resolveLinkPath(plan, activeLink) : [];
  const routeStart = activeLink ? deviceMap.get(activeLink.from) : null;
  const routeEnd = activeLink ? deviceMap.get(activeLink.to) : null;
  const temporaryRoute =
    routeDrawing && routeStart
      ? [
          routeStart,
          ...routeDraft,
          ...(pointer
            ? orthogonal(routeDraft.at(-1) ?? routeStart, pointer)
            : []),
        ]
      : [];
  const measureEnd = measurement.length === 1 ? pointer : measurement[1];
  const rulerLength = [1, 2, 5, 10, 20].reduce(
    (best, length) =>
      Math.abs(length * ppm - 90) < Math.abs(best * ppm - 90) ? length : best,
    1,
  );
  const step = plan.brief.width > 45 || size.width < 650 ? 10 : 5;
  const drawRect =
    drag?.kind === "draw"
      ? {
          x: Math.min(drag.start.x, drag.position.x),
          z: Math.min(drag.start.z, drag.position.z),
          width: Math.abs(drag.start.x - drag.position.x),
          depth: Math.abs(drag.start.z - drag.position.z),
        }
      : null;
  const roomLocked = !!room && (!!room.department || room.type === "server");
  const instruction = drawing
    ? "Arrastra sobre el plano para dibujar una sala. Mínimo 2,5 × 2,5 m."
    : routeDrawing
      ? "Pulsa para añadir tramos ortogonales; termina con Guardar ruta."
      : tool === "measure"
        ? "Marca dos puntos. Se muestra distancia recta en planta."
        : tool === "pan"
          ? "Arrastra para desplazar. Rueda para acercar y alejar."
          : "Selecciona y arrastra un equipo o una sala. También puedes editar sus coordenadas.";

  return (
    <section
      ref={editorRoot}
      className={`floor-editor${expanded ? " is-expanded" : ""}`}
      role={expanded ? "dialog" : "region"}
      aria-modal={expanded ? true : undefined}
      aria-label={expanded ? "Editor ampliado de planta" : "Editor de planta"}
      data-testid="floor-editor"
    >
      {expanded && (
        <div className="floor-editor-expanded-heading">
          <div>
            <MapIcon size={19} />
            <span>
              <strong>{plan.brief.name}</strong>
              <small>Editor 2D · Planta {floor + 1}</small>
            </span>
          </div>
          <span>Esc para restaurar · Ctrl+Z para deshacer</span>
        </div>
      )}
      <header className="floor-editor-toolbar">
        <div
          className="floor-editor-tools"
          role="toolbar"
          aria-label="Herramientas del plano"
        >
          {TOOLS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tool === id}
              onClick={() => changeTool(id)}
              title={label}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="floor-editor-view-tools">
          <label className="editor-check">
            <input
              type="checkbox"
              checked={snap}
              onChange={(event) => setSnap(event.target.checked)}
            />
            Ajustar 0,25 m
          </label>
          <button
            type="button"
            className="editor-icon"
            aria-label="Alejar plano"
            title="Alejar"
            onClick={() => zoom(1.25)}
          >
            <ZoomOut size={17} />
          </button>
          <button
            type="button"
            className="editor-icon"
            aria-label="Acercar plano"
            title="Acercar"
            onClick={() => zoom(0.8)}
          >
            <ZoomIn size={17} />
          </button>
          <button
            type="button"
            className="editor-icon"
            aria-label="Encuadrar planta"
            title="Encuadrar planta"
            onClick={() => setView(initialView(plan))}
          >
            <Crosshair size={17} />
          </button>
          <button
            ref={expandButton}
            type="button"
            className="floor-editor-expand"
            aria-pressed={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span>{expanded ? "Restaurar editor" : "Ampliar editor"}</span>
          </button>
        </div>
      </header>
      <div className="floor-editor-body">
        <div className="floor-editor-map-column">
          <div className="floor-editor-map-heading">
            <span>
              <MapIcon size={15} />
              Planta {floor + 1}
              <b>
                {plan.brief.width} × {plan.brief.depth} m
              </b>
            </span>
            <div>
              <label className="editor-check">
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(event) => setShowLabels(event.target.checked)}
                />
                Nombres
              </label>
              <label className="editor-check">
                <input
                  type="checkbox"
                  checked={showCables}
                  onChange={(event) => setShowCables(event.target.checked)}
                />
                Cableado
              </label>
              {(drawing || routeDrawing) && (
                <button
                  type="button"
                  className="editor-cancel-draw"
                  onClick={() => {
                    setDrawing(false);
                    setRouteDrawing(false);
                    setDrag(null);
                  }}
                >
                  <X size={14} />
                  Cancelar trazado
                </button>
              )}
            </div>
          </div>
          <div
            ref={viewport}
            className={`floor-editor-viewport tool-${tool} ${drawing || routeDrawing ? "drawing" : ""}`}
          >
            <svg
              ref={svg}
              data-testid="floor-editor-svg"
              viewBox={`${view.x} ${view.z} ${view.width} ${view.depth}`}
              preserveAspectRatio="xMidYMid meet"
              role="group"
              aria-label={`Plano editable de la planta ${floor + 1}. ${instruction}`}
              tabIndex={0}
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={() => setDrag(null)}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setDrawing(false);
                  setRouteDrawing(false);
                  setDrag(null);
                  setMeasurement([]);
                }
              }}
            >
              <defs>
                <pattern
                  id={`${idPrefix}-grid`}
                  width="1"
                  height="1"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 1 0 L 0 0 0 1"
                    fill="none"
                    stroke="#dce4ef"
                    strokeWidth=".6"
                    vectorEffect="non-scaling-stroke"
                    shapeRendering="crispEdges"
                  />
                </pattern>
                <pattern
                  id={`${idPrefix}-fine`}
                  width=".25"
                  height=".25"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="0" cy="0" r={0.65 / ppm} fill="#d2dceb" />
                </pattern>
              </defs>
              <rect
                x={view.x}
                y={view.z}
                width={view.width}
                height={view.depth}
                fill="#f7f9fc"
              />
              <rect
                x={view.x}
                y={view.z}
                width={view.width}
                height={view.depth}
                fill={`url(#${idPrefix}-grid)`}
              />
              <rect
                x="0"
                y="0"
                width={plan.brief.width}
                height={plan.brief.depth}
                fill="#fff"
                fillOpacity={background && showBackground ? 0.45 : 0.92}
                stroke="#9aacc4"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              {background && showBackground && (
                <image
                  data-testid="floor-editor-background"
                  href={`data:${background.mimeType};base64,${background.data}`}
                  x="0"
                  y="0"
                  transform={`translate(${backgroundTransform.x} ${backgroundTransform.z}) rotate(${backgroundTransform.rotation})`}
                  width={backgroundTransform.width}
                  height={backgroundTransform.depth}
                  preserveAspectRatio="none"
                  opacity={backgroundOpacity}
                  pointerEvents="none"
                />
              )}
              <CADOverlay plan={plan} floor={floor} />
              {rooms.map((item) => {
                const current =
                  drag?.kind === "room" && drag.id === item.id
                    ? {
                        ...item,
                        ...drag.position,
                        ...(item.boundary
                          ? {
                              boundary: mapBoundary(item.boundary, ([x, z]) => [
                                x + drag.position.x - item.x,
                                z + drag.position.z - item.z,
                              ]),
                            }
                          : {}),
                      }
                    : item;
                const selected = item.id === roomId;
                const maxChars = Math.max(
                  3,
                  Math.floor((current.width - 0.5) / (font * 0.6)),
                );
                const name =
                  current.name.length > maxChars
                    ? `${current.name.slice(0, maxChars - 1)}…`
                    : current.name;
                return (
                  <g
                    key={item.id}
                    data-testid={`editor-room-${item.id}`}
                    role="button"
                    tabIndex={selected ? 0 : -1}
                    aria-label={`${item.name}, ${item.width} por ${item.depth} metros`}
                    onPointerDown={(event) => startRoom(event, item)}
                    onKeyDown={(event) => keyboardMove(event, item, "room")}
                    className={`editor-room ${selected ? "selected" : ""}`}
                  >
                    <title>
                      {item.name} · {ROOM_LABELS[item.type]} · {item.width} ×{" "}
                      {item.depth} m
                    </title>
                    <path
                      d={roomPath(current)}
                      fillRule="evenodd"
                      fill={ROOM_FILLS[item.type]}
                      fillOpacity={background && showBackground ? 0.52 : 0.95}
                      stroke={selected ? "#4263eb" : "#b4c2d6"}
                      strokeWidth={selected ? 2.5 : 1.1}
                      vectorEffect="non-scaling-stroke"
                    />
                    {showLabels && (
                      <g pointerEvents="none">
                        <text
                          x={current.x + 0.3}
                          y={
                            current.type === "server"
                              ? current.z + current.depth - font * 2.3
                              : current.z + font * 1.6
                          }
                          fontSize={font}
                          fill={selected ? "#3152cf" : "#526780"}
                          fontWeight="600"
                        >
                          {name}
                        </text>
                        <text
                          x={current.x + 0.3}
                          y={
                            current.type === "server"
                              ? current.z + current.depth - font
                              : current.z + font * 2.95
                          }
                          fontSize={font * 0.92}
                          fill="#8090a7"
                        >
                          {round(current.width)} × {round(current.depth)} m
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
              <rect
                x="0"
                y="0"
                width={plan.brief.width}
                height={plan.brief.depth}
                fill={`url(#${idPrefix}-grid)`}
                opacity=".4"
                pointerEvents="none"
              />
              {snap && ppm > 25 && (
                <rect
                  x="0"
                  y="0"
                  width={plan.brief.width}
                  height={plan.brief.depth}
                  fill={`url(#${idPrefix}-fine)`}
                  opacity=".6"
                  pointerEvents="none"
                />
              )}
              <ArchitectureOverlay
                plan={plan}
                floor={floor}
                ppm={ppm}
                selected={selectedWall}
                onSelect={setSelectedWall}
                interactive={tool === "select"}
              />
              {showCables &&
                drawnLinks.map(({ link, path }) => (
                  <g
                    key={link.id}
                    onPointerDown={(event) => {
                      if (tool !== "cables" || routeDrawing) return;
                      event.stopPropagation();
                      chooseLink(link.id);
                    }}
                    className="editor-cable"
                  >
                    <title>
                      {deviceMap.get(link.from)?.label} →{" "}
                      {deviceMap.get(link.to)?.label} ·{" "}
                      {link.medium === "fiber" ? "Fibra óptica" : "Cat 6"} ·{" "}
                      {link.length} m estimados
                    </title>
                    <polyline
                      points={path
                        .map((point) => `${point[0]},${point[2]}`)
                        .join(" ")}
                      fill="none"
                      stroke={link.medium === "fiber" ? "#3b78ed" : "#37a9b8"}
                      strokeWidth={link.id === linkId ? 3 : 1.2}
                      strokeOpacity={
                        linkId ? (link.id === linkId ? 1 : 0.18) : 0.5
                      }
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={path
                        .map((point) => `${point[0]},${point[2]}`)
                        .join(" ")}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="12"
                      vectorEffect="non-scaling-stroke"
                      pointerEvents={
                        tool === "cables" && !routeDrawing ? "stroke" : "none"
                      }
                    />
                  </g>
                ))}
              {previewPlan.devices
                .filter((item) => item.floor === floor)
                .map((item) => (
                  <g
                    key={item.id}
                    data-testid={`editor-device-${item.id}`}
                    role="button"
                    tabIndex={item.id === selectedId ? 0 : -1}
                    aria-label={`${item.label}, ${TYPE_LABELS[item.type]}, X ${round(item.x)}, Z ${round(item.z)} metros`}
                    onPointerDown={(event) => startDevice(event, item)}
                    onKeyDown={(event) => keyboardMove(event, item, "device")}
                    className={`editor-device ${selectedId === item.id ? "selected" : ""}`}
                  >
                    <title>
                      {item.label} · {TYPE_LABELS[item.type]} ·{" "}
                      {item.ip ?? "Sin IP"} · VLAN {item.vlan ?? "—"}
                    </title>
                    <circle
                      cx={item.x}
                      cy={item.z}
                      r={12 / ppm}
                      fill="transparent"
                    />
                    {selectedId === item.id && (
                      <circle
                        cx={item.x}
                        cy={item.z}
                        r={11 / ppm}
                        fill="#e5ecff"
                        stroke="#4263eb"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                    {item.type === "computer" ? (
                      <rect
                        x={item.x - 5.5 / ppm}
                        y={item.z - 4 / ppm}
                        width={11 / ppm}
                        height={8 / ppm}
                        rx={1 / ppm}
                        fill={DEVICE_COLORS[item.type]}
                        stroke="#fff"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : item.type === "server" || item.type === "rack" ? (
                      <rect
                        x={item.x - 4 / ppm}
                        y={item.z - 6 / ppm}
                        width={8 / ppm}
                        height={12 / ppm}
                        rx={1 / ppm}
                        fill={DEVICE_COLORS[item.type]}
                        stroke="#fff"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : (
                      <circle
                        cx={item.x}
                        cy={item.z}
                        r={5.5 / ppm}
                        fill={DEVICE_COLORS[item.type]}
                        stroke="#fff"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                    {selectedId === item.id && (
                      <text
                        x={item.x + 13 / ppm}
                        y={item.z + 4 / ppm}
                        fontSize={font}
                        fontWeight="600"
                        fill="#3152cf"
                        stroke="#fff"
                        strokeWidth={3 / ppm}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {item.label}
                      </text>
                    )}
                  </g>
                ))}
              {drawRect && (
                <g pointerEvents="none">
                  <rect
                    x={drawRect.x}
                    y={drawRect.z}
                    width={drawRect.width}
                    height={drawRect.depth}
                    fill="#4263eb"
                    fillOpacity=".12"
                    stroke="#4263eb"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={drawRect.x + 0.2}
                    y={drawRect.z + font * 1.4}
                    fontSize={font}
                    fill="#3152cf"
                  >
                    {round(drawRect.width)} × {round(drawRect.depth)} m
                  </text>
                </g>
              )}
              {temporaryRoute.length > 1 && (
                <polyline
                  points={temporaryRoute
                    .map((point) => `${point.x},${point.z}`)
                    .join(" ")}
                  fill="none"
                  stroke="#4263eb"
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}
              {routeDrawing &&
                routeDraft.map((point, index) => (
                  <circle
                    key={index}
                    cx={point.x}
                    cy={point.z}
                    r={3.5 / ppm}
                    fill="#4263eb"
                    stroke="#fff"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
              {measurement.length > 0 && measureEnd && (
                <g pointerEvents="none">
                  <line
                    x1={measurement[0].x}
                    y1={measurement[0].z}
                    x2={measureEnd.x}
                    y2={measureEnd.z}
                    stroke="#765ad4"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                  {[measurement[0], measureEnd].map((point, index) => (
                    <circle
                      key={index}
                      cx={point.x}
                      cy={point.z}
                      r={4 / ppm}
                      fill="#765ad4"
                      stroke="#fff"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  <text
                    x={(measurement[0].x + measureEnd.x) / 2}
                    y={(measurement[0].z + measureEnd.z) / 2 - 9 / ppm}
                    textAnchor="middle"
                    fontSize={font * 1.1}
                    fontWeight="600"
                    fill="#6844bc"
                    stroke="#fff"
                    strokeWidth={4 / ppm}
                    paintOrder="stroke"
                  >
                    {distance(measurement[0], measureEnd).toFixed(2)} m
                  </text>
                </g>
              )}
              <g
                className="editor-rulers"
                pointerEvents="none"
                fontSize={font * 0.94}
                fill="#8191a8"
              >
                {Array.from(
                  { length: Math.floor(plan.brief.width / step) + 1 },
                  (_, i) => (
                    <text
                      key={`x-${i}`}
                      x={i * step}
                      y={-12 / ppm}
                      textAnchor="middle"
                    >
                      {i * step}
                    </text>
                  ),
                )}
                {Array.from(
                  { length: Math.floor(plan.brief.depth / step) + 1 },
                  (_, i) => (
                    <text
                      key={`z-${i}`}
                      x={-9 / ppm}
                      y={i * step + 3 / ppm}
                      textAnchor="end"
                    >
                      {i * step}
                    </text>
                  ),
                )}
                <text
                  x={plan.brief.width / 2}
                  y={-29 / ppm}
                  textAnchor="middle"
                  fill="#667b96"
                >
                  Ancho · metros
                </text>
                <text
                  x={-31 / ppm}
                  y={plan.brief.depth / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 ${-31 / ppm} ${plan.brief.depth / 2})`}
                  fill="#667b96"
                >
                  Fondo · metros
                </text>
              </g>
            </svg>
            <div
              className="editor-scale"
              aria-label={`Escala de ${rulerLength} metros`}
            >
              <i style={{ width: rulerLength * ppm }} />
              <span>{rulerLength} m</span>
            </div>
          </div>
          <div className="floor-editor-map-status">
            <span>{instruction}</span>
            <code>
              {pointer
                ? `X ${pointer.x.toFixed(2)} · Z ${pointer.z.toFixed(2)} m`
                : "Origen: esquina superior izquierda"}
            </code>
          </div>
          <div className="editor-legend">
            <span>
              <i style={{ background: "#5275d9" }} />
              Ordenadores
            </span>
            <span>
              <i style={{ background: "#344e78" }} />
              Servidores / racks
            </span>
            <span>
              <i style={{ background: "#249c7d" }} />
              Puntos Wi-Fi
            </span>
            <span>
              <i className="line" style={{ background: "#37a9b8" }} />
              Cat 6
            </span>
            <span>
              <i className="line" style={{ background: "#3b78ed" }} />
              Fibra
            </span>
          </div>
        </div>
        <aside
          className="floor-editor-inspector"
          aria-label="Propiedades del plano"
        >
          <div className="editor-inspector-heading">
            <Pencil size={16} />
            <h3>
              {device
                ? "Posición del equipo"
                : room
                  ? "Propiedades de la sala"
                  : activeLink
                    ? "Ruta del cable"
                    : "Herramientas de edición"}
            </h3>
          </div>
          <div className="editor-inspector-scroll">
            <div className="editor-picker-grid">
              <label>
                Equipo
                <select
                  aria-label="Seleccionar equipo del plano"
                  value={device?.id ?? ""}
                  onChange={(event) => {
                    chooseDevice(event.target.value || null);
                    setTool("devices");
                  }}
                >
                  <option value="">Seleccionar un equipo…</option>
                  {[...devices]
                    .sort((a, b) => a.label.localeCompare(b.label, "es"))
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Sala
                <select
                  aria-label="Seleccionar sala del plano"
                  value={room?.id ?? ""}
                  onChange={(event) => {
                    chooseRoom(event.target.value || null);
                    setTool("rooms");
                  }}
                >
                  <option value="">Seleccionar una sala…</option>
                  {rooms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {device && (
              <form
                className="editor-property-form"
                noValidate
                onSubmit={saveDevice}
              >
                <div className="editor-object-title">
                  <span
                    className="editor-object-dot"
                    style={{ background: DEVICE_COLORS[device.type] }}
                  />
                  <div>
                    <strong>{device.label}</strong>
                    <small>
                      {TYPE_LABELS[device.type]} ·{" "}
                      {device.ip ?? "Sin dirección IP"}
                    </small>
                  </div>
                </div>
                <div className="editor-input-grid">
                  <label>
                    X (m)
                    <input
                      aria-label="Posición X del equipo"
                      type="number"
                      step={snap ? 0.25 : 0.01}
                      required
                      value={deviceFields.x}
                      onChange={(event) =>
                        setDeviceFields({
                          ...deviceFields,
                          x: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Z (m)
                    <input
                      aria-label="Posición Z del equipo"
                      type="number"
                      step={snap ? 0.25 : 0.01}
                      required
                      value={deviceFields.z}
                      onChange={(event) =>
                        setDeviceFields({
                          ...deviceFields,
                          z: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
                <label>
                  Ubicación
                  <select
                    aria-label="Sala del equipo"
                    value={deviceFields.roomId}
                    onChange={(event) =>
                      setDeviceFields({
                        ...deviceFields,
                        roomId: event.target.value,
                      })
                    }
                  >
                    {rooms.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="editor-button primary">
                  <Check size={15} />
                  Aplicar posición
                </button>
                <p className="editor-note">
                  Coordenadas del centro del equipo. Los ordenadores conservan
                  su departamento y planta. Las conexiones se actualizan al
                  moverlo.
                </p>
                <div className="editor-related-links">
                  <h4>Conexiones · {linkedDevices.length}</h4>
                  {linkedDevices.map((link) => (
                    <button
                      type="button"
                      key={link.id}
                      onClick={() => chooseLink(link.id)}
                    >
                      <Cable size={14} />
                      <span>
                        {
                          deviceMap.get(
                            link.from === device.id ? link.to : link.from,
                          )?.label
                        }
                        <small>
                          {link.medium === "fiber" ? "Fibra" : "Cat 6"} ·{" "}
                          {link.length} m estimados
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </form>
            )}
            {room && (
              <form
                className="editor-property-form"
                noValidate
                onSubmit={saveRoom}
              >
                <label>
                  Nombre
                  <input
                    aria-label="Nombre de la sala"
                    value={fields.name}
                    required
                    maxLength={100}
                    onChange={(event) =>
                      setFields({ ...fields, name: event.target.value })
                    }
                  />
                </label>
                <label>
                  Uso
                  <select
                    aria-label="Tipo de sala"
                    value={fields.type}
                    disabled={roomLocked}
                    onChange={(event) =>
                      setFields({
                        ...fields,
                        type: event.target.value as RoomType,
                      })
                    }
                  >
                    {Object.entries(ROOM_LABELS).map(([type, label]) => (
                      <option key={type} value={type}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="editor-input-grid">
                  {(["x", "z", "width", "depth"] as const).map((key) => (
                    <label key={key}>
                      {
                        {
                          x: "X (m)",
                          z: "Z (m)",
                          width: "Ancho (m)",
                          depth: "Fondo (m)",
                        }[key]
                      }
                      <input
                        aria-label={`${{ x: "Posición X", z: "Posición Z", width: "Ancho", depth: "Fondo" }[key]} de la sala`}
                        type="number"
                        step={snap ? 0.25 : 0.01}
                        min={key === "width" || key === "depth" ? 2.5 : 0}
                        required
                        value={fields[key]}
                        onChange={(event) =>
                          setFields({
                            ...fields,
                            [key]: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <button type="submit" className="editor-button primary">
                  <Check size={15} />
                  Aplicar sala
                </button>
                <button
                  type="button"
                  className="editor-button danger"
                  disabled={roomLocked}
                  onClick={() => {
                    if (
                      commit(
                        () => removeRoom(plan, room.id),
                        `Eliminar ${room.name}`,
                      )
                    )
                      setRoomId(null);
                  }}
                >
                  <Trash2 size={14} />
                  Eliminar sala auxiliar
                </button>
                <p className="editor-note">
                  {roomLocked
                    ? "Esta sala satisface un requisito del proyecto. Su departamento, planta y uso están protegidos."
                    : "Las salas deben quedar dentro del edificio y no solaparse. Si contienen equipos, se validará su nueva ubicación."}
                </p>
              </form>
            )}
            {(tool === "cables" || activeLink) && (
              <div className="editor-route-panel">
                <label>
                  Conexión
                  <select
                    aria-label="Seleccionar cable del plano"
                    value={activeLink?.id ?? ""}
                    onChange={(event) => chooseLink(event.target.value || null)}
                  >
                    <option value="">Seleccionar conexión…</option>
                    {links.map((link) => (
                      <option key={link.id} value={link.id}>
                        {deviceMap.get(link.from)?.label} →{" "}
                        {deviceMap.get(link.to)?.label}
                      </option>
                    ))}
                  </select>
                </label>
                {activeLink && (
                  <>
                    <div className="editor-route-summary">
                      <b>
                        {activeLink.medium === "fiber"
                          ? "Fibra óptica"
                          : "Cobre Cat 6"}
                      </b>
                      <span>{activeLink.length} m estimados</span>
                      <small>
                        {routeStart?.label} → {routeEnd?.label}
                      </small>
                    </div>
                    {linkReadonly ? (
                      <p className="editor-note">
                        Conexión entre plantas. El tramo vertical y sus ramales
                        se consultan en 3D; la edición manual de montantes
                        todavía no está disponible.
                      </p>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="editor-button primary"
                          onClick={() => {
                            setRouteDrawing(true);
                            setRouteDraft([]);
                            setDrawing(false);
                            setTool("cables");
                          }}
                        >
                          <Pencil size={14} />
                          Trazar ruta
                        </button>
                        {routeDrawing && (
                          <>
                            <p className="editor-note">
                              Cada clic añade un recorrido X/Z a{" "}
                              {round(floorElevation(plan, floor) + 1.65)} m de
                              altura absoluta. Los extremos se conectan
                              automáticamente a los equipos.
                            </p>
                            <div className="editor-route-points">
                              {routeDraft.map((point, index) => (
                                <span key={index}>
                                  {index + 1}. X {point.x.toFixed(2)} · Z{" "}
                                  {point.z.toFixed(2)} m
                                </span>
                              ))}
                            </div>
                            <div className="editor-button-row">
                              <button
                                type="button"
                                className="editor-button"
                                disabled={!routeDraft.length}
                                onClick={() =>
                                  setRouteDraft((old) => old.slice(0, -1))
                                }
                              >
                                Quitar punto
                              </button>
                              <button
                                type="button"
                                className="editor-button primary"
                                disabled={!routeDraft.length}
                                onClick={saveRoute}
                              >
                                <Check size={14} />
                                Guardar ruta
                              </button>
                            </div>
                          </>
                        )}
                        <button
                          type="button"
                          className="editor-button"
                          onClick={() => {
                            if (
                              commit(
                                () => updateCableRoute(plan, activeLink.id, []),
                                "Restaurar ruta automática",
                              )
                            ) {
                              setRouteDrawing(false);
                              setRouteDraft([]);
                            }
                          }}
                        >
                          <RotateCcw size={14} />
                          Restaurar ruta automática
                        </button>
                        <details className="editor-path-details">
                          <summary>
                            Coordenadas del recorrido · {activePath.length}{" "}
                            puntos
                          </summary>
                          {activePath.map((point, index) => (
                            <code key={index}>
                              {index + 1}.{" "}
                              {point
                                .map((value) => value.toFixed(2))
                                .join(" / ")}{" "}
                              m
                            </code>
                          ))}
                        </details>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
            {tool === "measure" && (
              <div className="editor-measure-panel">
                <Ruler size={21} />
                <h4>
                  {measurement.length === 2
                    ? `${distance(measurement[0], measurement[1]).toFixed(2)} m`
                    : "Marca dos puntos en el plano"}
                </h4>
                <p>
                  Distancia euclídea en planta, sin altura ni reserva de
                  instalación. Las longitudes de cable incluyen su recorrido 3D
                  y margen.
                </p>
                <button
                  type="button"
                  className="editor-button"
                  onClick={() => setMeasurement([])}
                >
                  Nueva medición
                </button>
              </div>
            )}
            {room && (
              <RoomBoundaryEditor
                room={room}
                onApply={(boundary) =>
                  commit(
                    () => updateRoomBoundary(plan, room.id, boundary),
                    `Editar contorno de ${room.name}`,
                  )
                }
              />
            )}
            {tool === "rooms" && (
              <div className="editor-add-room">
                <h4>
                  <Plus size={15} />
                  Añadir sala auxiliar
                </h4>
                <label>
                  Uso de la nueva sala
                  <select
                    aria-label="Tipo de nueva sala"
                    value={newRoomType}
                    onChange={(event) =>
                      setNewRoomType(
                        event.target.value as "meeting" | "utility",
                      )
                    }
                  >
                    <option value="meeting">Sala de reuniones</option>
                    <option value="utility">Sala auxiliar</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="editor-button primary"
                  onClick={() => {
                    setDrawing(true);
                    setRouteDrawing(false);
                  }}
                >
                  <Pencil size={14} />
                  Dibujar sala
                </button>
                <button
                  type="button"
                  className="editor-button"
                  onClick={addFreeRoom}
                >
                  <Plus size={14} />
                  Buscar espacio de 3 × 3 m
                </button>
                <p className="editor-note">
                  Dibuja un rectángulo libre de al menos 2,5 × 2,5 m. También
                  puedes buscar una ubicación sin arrastrar.
                </p>
              </div>
            )}
            {!device &&
              !room &&
              !activeLink &&
              tool !== "measure" &&
              tool !== "rooms" && (
                <div className="editor-empty-selection">
                  <Move size={25} />
                  <h4>Precisión, a tu manera.</h4>
                  <p>
                    Selecciona en el plano o en las listas para editar
                    coordenadas. Arrastra para mover; utiliza las flechas del
                    teclado para ajustar.
                  </p>
                  <small>
                    Flechas: {snap ? "0,25" : "0,10"} m · Mayús: 1 m · Esc:
                    cancelar
                  </small>
                </div>
              )}
            <details className="editor-background-panel" open={!!background}>
              <summary>Plano de referencia</summary>
              {background ? (
                <>
                  <label className="editor-check">
                    <input
                      type="checkbox"
                      checked={showBackground}
                      onChange={(event) =>
                        setShowBackground(event.target.checked)
                      }
                    />
                    Mostrar plano original
                  </label>
                  <label>
                    Opacidad · {Math.round(backgroundOpacity * 100)} %
                    <input
                      aria-label="Opacidad del plano de referencia"
                      type="range"
                      min="0"
                      max="1"
                      step=".05"
                      value={backgroundOpacity}
                      onChange={(event) =>
                        setBackgroundOpacity(Number(event.target.value))
                      }
                    />
                  </label>
                  {reference && (
                    <ReferenceAlignment
                      reference={reference}
                      brief={plan.brief}
                      points={measurement}
                      onApply={(transform) =>
                        commit(
                          () => ({
                            ...plan,
                            floorPlanReferences: validateFloorPlanReferences(
                              plan.floorPlanReferences?.map((ref) =>
                                ref.id === reference.id
                                  ? { ...ref, transform }
                                  : ref,
                              ),
                              plan.brief,
                            ),
                          }),
                          "Alinear plano de referencia",
                        )
                      }
                    />
                  )}
                </>
              ) : (
                <p>
                  No hay un plano de referencia local para esta planta. Los
                  archivos adjuntos se conservan en la biblioteca del
                  escritorio.
                </p>
              )}
            </details>
            <ArchitecturePanel
              plan={plan}
              floor={floor}
              points={measurement}
              selectedWall={selectedWall}
              onSelectWall={setSelectedWall}
              onApply={(design, label) =>
                commit(() => rebuildDesign(plan, design), label)
              }
            />
            <CADImporter
              plan={plan}
              floor={floor}
              onApply={(design, label) =>
                commit(() => rebuildDesign(plan, design), label)
              }
            />
            <details className="editor-device-table">
              <summary>Lista de posiciones · {devices.length}</summary>
              <table>
                <thead>
                  <tr>
                    <th>Equipo</th>
                    <th>X / Z (m)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {devices.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {item.label}
                        <small>{TYPE_LABELS[item.type]}</small>
                      </td>
                      <td>
                        {item.x.toFixed(2)} / {item.z.toFixed(2)}
                      </td>
                      <td>
                        <button
                          type="button"
                          aria-label={`Editar posición de ${item.label}`}
                          onClick={() => chooseDevice(item.id)}
                        >
                          <Pencil size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            <details className="editor-reset">
              <summary>Restaurar posiciones y rutas</summary>
              <p>
                Elimina todos los desplazamientos de equipos y las rutas
                manuales del proyecto. Las salas conservan su geometría actual.
              </p>
              <button
                type="button"
                className="editor-button danger"
                onClick={() =>
                  commit(
                    () => resetProjectEdits(plan),
                    "Restaurar posiciones y rutas del proyecto",
                  )
                }
              >
                <RotateCcw size={14} />
                Restaurar posiciones y rutas
              </button>
            </details>
          </div>
        </aside>
      </div>
      <div className="editor-live-status" role="status" aria-live="polite">
        {status ||
          `${rooms.length} salas y ${devices.length} equipos en esta planta. Las medidas están expresadas en metros.`}
      </div>
    </section>
  );
}

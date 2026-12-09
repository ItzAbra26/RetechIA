import type {
  Brief,
  BuildingDesign,
  Device,
  Link,
  Plan,
  Room,
  Subnet,
} from "./types";
import {
  ipString,
  ipv4,
  parseNetwork,
  validateBrief,
  validateDesign,
} from "./schema";
import { estimatedLinkLength } from "./routes";
import { floorElevation } from './architecture';
import {
  computerSlots,
  hardwareSlots,
  roomContainsRectangle,
} from "./geometry";
export { validateBrief, validateDesign, validatePlan } from "./schema";

export function createLocalDesign(input: Brief): BuildingDesign {
  const brief = validateBrief(input);
  const rooms: Room[] = [];
  const serviceWidth = Math.max(5.8, brief.width * 0.24);
  for (let floor = 0; floor < brief.floors; floor++) {
    rooms.push({
      id: `tech-${floor}`,
      name:
        floor === 0
          ? brief.serverCount > 0
            ? "Sala de servidores"
            : "Cuarto de comunicaciones"
          : `Sala técnica · P${floor + 1}`,
      type: floor === 0 && brief.serverCount > 0 ? "server" : "utility",
      floor,
      x: 0.6,
      z: 0.6,
      width: serviceWidth - 1,
      depth: brief.depth * 0.39,
    });
    rooms.push({
      id: `meeting-${floor}`,
      name: "Sala de reuniones",
      type: "meeting",
      floor,
      x: 0.6,
      z: brief.depth * 0.44,
      width: serviceWidth - 1,
      depth: brief.depth * 0.27,
    });
    rooms.push({
      id: `reception-${floor}`,
      name: floor === 0 ? "Recepción" : "Zona común",
      type: floor === 0 ? "reception" : "utility",
      floor,
      x: 0.6,
      z: brief.depth * 0.76,
      width: serviceWidth - 1,
      depth: Math.max(2.5, brief.depth * 0.24 - 0.6),
    });
    const deps = brief.departments.filter((d) => d.floor === floor);
    const cols = Math.max(1, Math.ceil(Math.sqrt(deps.length)));
    const rows = Math.max(1, Math.ceil(deps.length / cols));
    const cellW = (brief.width - serviceWidth - 1) / cols,
      cellD = (brief.depth - 1.2) / rows;
    deps.forEach((dep, i) =>
      rooms.push({
        id: `dept-${brief.departments.indexOf(dep)}`,
        name: dep.name,
        type: "office",
        department: dep.name,
        floor,
        x: serviceWidth + 0.4 + (i % cols) * cellW,
        z: 0.6 + Math.floor(i / cols) * cellD,
        width: cellW - 0.5,
        depth: cellD - 0.5,
      }),
    );
  }
  return validateDesign(
    {
      rooms,
      summary: `Distribución paramétrica de ${brief.name}: ${brief.floors} plantas, ${brief.width} × ${brief.depth} m.`,
      assumptions: [
        "Diseño local paramétrico: no interpreta el texto libre ni sustituye la generación mediante IA.",
        "Las dimensiones se interpretan como superficie útil rectangular; estructura, escaleras y accesibilidad se deben resolver en el proyecto arquitectónico.",
      ],
    },
    brief,
  );
}

export function allocateSubnets(
  brief: Brief,
  managementHosts: number,
): Subnet[] {
  const base = parseNetwork(brief.baseNetwork);
  const requests = [
    { department: "Gestión", hosts: managementHosts, floor: 0, vlan: 10 },
    {
      department: "Servidores",
      hosts: Math.max(1, brief.serverCount),
      floor: 0,
      vlan: 20,
    },
    ...brief.departments.map((d, i) => ({
      department: d.name,
      hosts: Math.ceil(d.hosts * (1 + brief.growthPercent / 100)),
      floor: d.floor,
      vlan: 100 + i,
    })),
  ];
  const sized = requests
    .map((r) => ({ ...r, size: 2 ** Math.ceil(Math.log2(r.hosts + 3)) }))
    .sort((a, b) => b.size - a.size || a.vlan - b.vlan);
  let address = base.address;
  return sized.map((r) => {
    if (address + r.size - 1 > base.last)
      throw new Error(
        `La red ${brief.baseNetwork} no tiene espacio para ${r.department}, su crecimiento y las redes de gestión/servidores. Usa una red mayor.`,
      );
    const networkAddress = ipString(address);
    const last = address + r.size - 1;
    address += r.size;
    return {
      department: r.department,
      networkAddress,
      cidr: 32 - Math.log2(r.size),
      usableHosts: r.size - 2,
      firstUsableIp: ipString(last - r.size + 2),
      lastUsableIp: ipString(last - 1),
      broadcastAddress: ipString(last),
      gateway: ipString(last - r.size + 2),
      vlan: r.vlan,
      hosts: r.hosts,
      floor: r.floor,
    };
  });
}

export function createPlan(
  input: Brief,
  inputDesign: BuildingDesign,
  source: "ai" | "local",
): Plan {
  const brief = validateBrief(input);
  const design = validateDesign(inputDesign, brief);
  const devices: Device[] = [];
  const links: Link[] = [];
  const technical = (floor: number) =>
    design.rooms.find((r) => r.floor === floor && r.type === "server") ??
    design.rooms.find((r) => r.floor === floor && r.type === "utility")!;
  const add = (
    type: Device["type"],
    id: string,
    label: string,
    room: Room,
    x: number,
    z: number,
    extra: Partial<Device> = {},
  ): Device => {
    const dev = {
      id,
      label,
      type,
      floor: room.floor,
      x,
      z,
      roomId: room.id,
      ...extra,
    };
    devices.push(dev);
    return dev;
  };
  const center = (r: Room): [number, number] => [
    r.x + r.width / 2,
    r.z + r.depth / 2,
  ];
  const tech = technical(0);
  const [tx, tz] = center(tech);
  const router = add(
    "router",
    "router-01",
    "Gateway / firewall",
    tech,
    tx - 0.7,
    tz - 0.6,
    { vlan: 10 },
  );
  const core = add(
    "switch",
    "core-01",
    "Core principal",
    tech,
    tx + 0.6,
    tz - 0.7,
    { vlan: 10, ports: 24 },
  );
  const secondary = brief.redundancy
    ? add("switch", "core-02", "Core de respaldo", tech, tx + 0.6, tz + 0.1, {
        vlan: 10,
        ports: 24,
      })
    : null;
  const connect = (
    a: Device,
    b: Device,
    medium: Link["medium"],
    layer: Link["layer"],
  ) => {
    const length = estimatedLinkLength(a, b);
    links.push({
      id: `cable-${links.length + 1}`,
      from: a.id,
      to: b.id,
      medium,
      layer,
      length,
    });
  };
  connect(router, core, "cat6", "backbone");
  if (secondary) connect(router, secondary, "cat6", "backbone");
  const floorSwitches: Record<number, Device[]> = {};
  for (let floor = 0; floor < brief.floors; floor++) {
    const r = technical(floor);
    const [x, z] = center(r);
    add("rack", `rack-${floor}`, `Rack · Planta ${floor + 1}`, r, x, z + 0.6);
    const endpoints =
      brief.departments
        .filter((d) => d.floor === floor)
        .reduce((n, d) => n + d.hosts, 0) +
      (brief.wifi ? brief.accessPointsPerFloor : 0) +
      (floor === 0 ? brief.serverCount : 0);
    const count = Math.max(
      1,
      Math.ceil(Math.ceil(endpoints * (1 + brief.growthPercent / 100)) / 24),
    );
    floorSwitches[floor] = [];
    for (let s = 0; s < count; s++) {
      const sw = add(
        "switch",
        `sw-${floor}-${s}`,
        `Switch P${floor + 1} · ${s + 1}`,
        r,
        r.x + 0.5 + (s % 3) * 0.6,
        r.z + 0.6 + Math.floor(s / 3) * 0.45,
        { vlan: 10, ports: 24 },
      );
      floorSwitches[floor].push(sw);
      connect(core, sw, "fiber", "backbone");
      if (secondary) connect(secondary, sw, "fiber", "backbone");
    }
  }
  const usedPorts = new Map<string, number>();
  const accessConnect = (dev: Device) => {
    const sw = floorSwitches[dev.floor].find(
      (s) => (usedPorts.get(s.id) ?? 0) < 24,
    );
    if (!sw)
      throw new Error("No hay puertos suficientes en los switches de acceso.");
    connect(sw, dev, "cat6", "access");
    usedPorts.set(sw.id, (usedPorts.get(sw.id) ?? 0) + 1);
  };
  for (let i = 0; i < brief.serverCount; i++) {
    const s = add(
      "server",
      `server-${i + 1}`,
      i === 0
        ? "Servidor de archivos"
        : i === 1
          ? "Monitorización / servicios"
          : `Servidor ${i + 1}`,
      tech,
      tx - 0.6 + (i % 3) * 0.65,
      tz + 0.2 + Math.floor(i / 3) * 0.7,
      { vlan: 20 },
    );
    accessConnect(s);
  }
  for (const [di, dep] of brief.departments.entries()) {
    const r = design.rooms.find((r) => r.department === dep.name)!;
    if (r.boundary) {
      const slots = computerSlots(r);
      if (slots.length < dep.hosts)
        throw new Error(
          `El contorno de ${r.name} no dispone de posiciones para ${dep.hosts} puestos.`,
        );
      for (let h = 0; h < dep.hosts; h++) {
        const dev = add(
          "computer",
          `pc-${di}-${h + 1}`,
          `${dep.name} · PC ${String(h + 1).padStart(2, "0")}`,
          r,
          slots[h][0],
          slots[h][1],
          { vlan: 100 + di },
        );
        accessConnect(dev);
      }
      continue;
    }
    const maxCols = Math.floor((r.width - 1) / 1.5),
      maxRows = Math.floor((r.depth - 1) / 1.9);
    const idealCols = Math.ceil(
      Math.sqrt(((dep.hosts * r.width) / r.depth) * (1.9 / 1.5)),
    );
    const cols = Math.min(
      dep.hosts,
      maxCols,
      Math.max(Math.ceil(dep.hosts / maxRows), idealCols),
    );
    const rows = Math.ceil(dep.hosts / cols);
    const pitchX = cols > 1 ? Math.min(2, (r.width - 1.5) / (cols - 1)) : 1.5;
    const pitchZ = rows > 1 ? Math.min(2.3, (r.depth - 1.7) / (rows - 1)) : 1.9;
    // The chair extends 0.90 m towards +Z and the desk 0.36 m towards -Z.
    // Center the complete furniture footprint, including a partially filled last row.
    const firstZ = r.z + r.depth / 2 - 0.27 - ((rows - 1) * pitchZ) / 2;
    for (let h = 0; h < dep.hosts; h++) {
      const row = Math.floor(h / cols),
        rowCols = Math.min(cols, dep.hosts - row * cols);
      const x =
        r.x + r.width / 2 - ((rowCols - 1) * pitchX) / 2 + (h % cols) * pitchX;
      const z = firstZ + row * pitchZ;
      const dev = add(
        "computer",
        `pc-${di}-${h + 1}`,
        `${dep.name} · PC ${String(h + 1).padStart(2, "0")}`,
        r,
        x,
        z,
        { vlan: 100 + di },
      );
      accessConnect(dev);
    }
  }
  // Physical hardware is laid out on separate positions; racks and servers are not duplicate meshes at one point.
  for (let floor = 0; floor < brief.floors; floor++) {
    const r = technical(floor);
    const hardware = devices.filter(
      (d) => d.floor === floor && d.type !== "computer" && d.type !== "ap",
    );
    const cols = Math.floor((r.width - 0.2) / 1.4),
      rows = Math.floor((r.depth - 0.2) / 1.4);
    const polygonSlots = r.boundary ? hardwareSlots(r) : null;
    if ((polygonSlots ? polygonSlots.length : cols * rows) < hardware.length)
      throw new Error(
        `Amplía la sala técnica de la planta ${floor + 1}: no caben ${hardware.length} equipos y racks.`,
      );
    hardware.forEach((d, i) => {
      d.x = polygonSlots ? polygonSlots[i][0] : r.x + 0.7 + (i % cols) * 1.4;
      d.z = polygonSlots
        ? polygonSlots[i][1]
        : r.z + 0.7 + Math.floor(i / cols) * 1.4;
    });
  }
  for (let floor = 0; floor < brief.floors; floor++)
    if (brief.wifi) {
      const floorRooms = design.rooms.filter((r) => r.floor === floor);
      const roomRank = (r: Room) =>
        r.type === "meeting" || r.type === "reception"
          ? 0
          : r.type === "utility"
            ? 1
            : r.type === "server"
              ? 2
              : 3;
      floorRooms.sort((a, b) => roomRank(a) - roomRank(b));
      for (let n = 0; n < brief.accessPointsPerFloor; n++) {
        let location:
          { room: Room; x: number; z: number; score: number } | undefined;
        const otherAps = devices.filter(
          (d) => d.floor === floor && d.type === "ap",
        );
        for (const room of floorRooms) {
          for (const x of [
            room.x + 0.6,
            room.x + room.width / 2,
            room.x + room.width - 0.6,
          ])
            for (const z of [
              room.z + 0.6,
              room.z + room.depth / 2,
              room.z + room.depth - 0.6,
            ]) {
              if (!roomContainsRectangle(room, x - 0.3, z - 0.3, 0.6, 0.6))
                continue;
              if (
                devices.some(
                  (d) =>
                    d.floor === floor &&
                    d.roomId === room.id &&
                    (d.type === "computer"
                      ? Math.abs(d.x - x) < 1 &&
                        z - d.z > -0.75 &&
                        z - d.z < 1.3
                      : Math.hypot(d.x - x, d.z - z) < 1.1),
                )
              )
                continue;
              const separation = otherAps.length
                ? Math.min(...otherAps.map((d) => Math.hypot(d.x - x, d.z - z)))
                : Math.min(room.width, room.depth);
              const score = separation - roomRank(room) * 2;
              if (!location || score > location.score)
                location = { room, x, z, score };
            }
        }
        if (!location)
          throw new Error(
            `No hay espacio libre para los AP de la planta ${floor + 1}. Amplía las salas o reduce los puntos Wi-Fi.`,
          );
        const id =
          brief.accessPointsPerFloor === 1
            ? `ap-${floor}`
            : `ap-${floor}-${n + 1}`;
        const ap = add(
          "ap",
          id,
          `Wi-Fi · Planta ${floor + 1}${brief.accessPointsPerFloor > 1 ? ` · AP ${n + 1}` : ""}`,
          location.room,
          location.x,
          location.z,
          { vlan: 10 },
        );
        accessConnect(ap);
      }
    }
  for (const link of links) {
    const a = devices.find((d) => d.id === link.from)!,
      b = devices.find((d) => d.id === link.to)!;
    link.length = estimatedLinkLength(a, b, 3.6, Array.from({length:brief.floors},(_,i)=>floorElevation({design},i)));
  }
  const management = devices.filter((d) => d.vlan === 10);
  const subnets = allocateSubnets(brief, management.length + 5);
  const nextIp = new Map<number, number>();
  subnets.forEach((s) => nextIp.set(s.vlan, ipv4(s.networkAddress) + 2));
  const mgmt = subnets.find((s) => s.vlan === 10)!;
  router.ip = mgmt.gateway;
  for (const d of devices)
    if (d.vlan && d.id !== router.id) {
      const next = nextIp.get(d.vlan)!;
      const subnet = subnets.find((s) => s.vlan === d.vlan)!;
      if (next > ipv4(subnet.lastUsableIp))
        throw new Error("La red asignada no tiene suficientes IP utilizables.");
      d.ip = ipString(next);
      nextIp.set(d.vlan, next + 1);
    }
  const warnings = [
    "Las rutas de cableado son estimaciones Manhattan con un 15 % de margen; medir in situ y certificar cada enlace.",
    "Distribución conceptual: verificar estructura, pasos de instalaciones, distancias, cobertura Wi-Fi, accesibilidad y normativa local.",
    "La documentación contiene plantillas para RouterOS 7 y switches Cisco IOS; adaptar modelo, interfaces y credenciales antes de aplicarlas.",
  ];
  if (source === "local")
    warnings.push(
      "Modo local: el texto libre no se ha interpretado mediante IA.",
    );
  if (brief.wifi && !brief.poe)
    warnings.push(
      "Los puntos Wi-Fi necesitan alimentación externa o inyectores PoE.",
    );
  if (brief.redundancy)
    warnings.push(
      "Doble core con RSTP: el gateway, WAN y servidores siguen siendo puntos únicos de fallo. No se promete alta disponibilidad completa.",
    );
  if (links.some((l) => l.medium === "cat6" && l.length > 90))
    warnings.push(
      "Hay enlaces de cobre estimados de más de 90 m: reubicar el rack o incorporar distribución adicional/fibra.",
    );
  return {
    version: 1,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source,
    brief,
    design,
    subnets,
    devices,
    links,
    warnings,
  };
}

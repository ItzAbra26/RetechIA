import type { BudgetSettings, EngineeringProfile, Plan } from "./types";
import {
  DEFAULT_BUDGET_SETTINGS,
  DEFAULT_ENGINEERING_PROFILE,
} from "./profiles";
import { resolveLinkPath } from "./routes";
import {
  modelFor,
  modelsFor,
  opticFor,
  hardwareFindings,
  OPTICAL_CATALOGUE,
} from "./catalogue";

export interface Finding {
  id: string;
  severity: "error" | "warning" | "info";
  title: string;
  detail: string;
  recommendation: string;
  floor?: number;
  deviceId?: string;
  linkId?: string;
}
export interface MaterialLine {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: "ud" | "m";
  basis: string;
}
export interface PricedLine extends MaterialLine {
  unitPrice: number | null;
  subtotal: number | null;
}
export interface CostEstimate {
  lines: PricedLine[];
  materials: number;
  labor: number;
  contingency: number;
  subtotal: number;
  tax: number;
  total: number;
  missingPrices: number;
  complete: boolean;
  settings: BudgetSettings;
}

export function profileFor(plan: Plan): EngineeringProfile {
  return plan.engineering ?? DEFAULT_ENGINEERING_PROFILE;
}
export function budgetFor(plan: Plan): BudgetSettings {
  return plan.budget ?? DEFAULT_BUDGET_SETTINGS;
}
export function pathLength(points: number[][]) {
  return points
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(...p.map((v, j) => v - points[i][j])),
      0,
    );
}

export function materialList(plan: Plan): MaterialLine[] {
  const count = (test: (d: Plan["devices"][number]) => boolean) =>
    plan.devices.filter((d) => test(d) && !modelFor(plan, d.id)).length;
  const accessLinks = plan.links.filter((l) => l.layer === "access");
  const copper = plan.links.filter((l) => l.medium === "cat6"),
    fiber = plan.links.filter((l) => l.medium === "fiber");
  const rows: MaterialLine[] = [];
  const add = (
    id: string,
    name: string,
    category: string,
    quantity: number,
    unit: "ud" | "m",
    basis: string,
  ) => {
    if (quantity > 0) rows.push({ id, name, category, quantity, unit, basis });
  };
  add(
    "gateway",
    "Gateway / firewall",
    "Electrónica",
    count((d) => d.type === "router" || d.type === "firewall"),
    "ud",
    "Equipos del inventario; validar caudal y funciones contra el modelo elegido.",
  );
  add(
    "core-switch",
    "Switch de distribución / core",
    "Electrónica",
    count((d) => d.type === "switch" && d.id.startsWith("core-")),
    "ud",
    "Core principal y respaldo, si está solicitado.",
  );
  add(
    "access-switch",
    "Switch gestionable de acceso",
    "Electrónica",
    count((d) => d.type === "switch" && !d.id.startsWith("core-")),
    "ud",
    "Switches calculados por planta y reserva de crecimiento; revisar perfil de puertos y PoE.",
  );
  add(
    "server",
    "Servidor",
    "Equipos",
    count((d) => d.type === "server"),
    "ud",
    "Servidores solicitados; especificación de CPU, almacenamiento, licencias y copias pendiente del cliente.",
  );
  add(
    "workstation",
    "Ordenador / puesto de trabajo",
    "Equipos",
    count((d) => d.type === "computer"),
    "ud",
    "Puestos instalados del inventario; no incluye equipos futuros de la reserva.",
  );
  add(
    "ap",
    "Punto de acceso Wi-Fi",
    "Electrónica",
    count((d) => d.type === "ap"),
    "ud",
    "AP solicitados, no una certificación de cobertura RF.",
  );
  add(
    "rack",
    "Rack de comunicaciones",
    "Infraestructura",
    count((d) => d.type === "rack"),
    "ud",
    "Racks del inventario; unidades y potencia según perfil técnico.",
  );
  let panels = 0;
  for (let floor = 0; floor < plan.brief.floors; floor++) {
    const n = accessLinks.filter(
      (l) => plan.devices.find((d) => d.id === l.to)?.floor === floor,
    ).length;
    panels += Math.ceil((n * (1 + plan.brief.growthPercent / 100)) / 24);
  }
  add(
    "patch-panel",
    "Patch panel de cobre de 24 puertos",
    "Cableado",
    panels,
    "ud",
    "Redondeo por planta de tomas de acceso con crecimiento; comprobar ocupación del rack.",
  );
  add(
    "cat6",
    "Cable Cat 6",
    "Cableado",
    Math.ceil(copper.reduce((s, l) => s + l.length, 0)),
    "m",
    "Suma de trazados con 3 m de reserva por enlace y 15 % de margen; medir en obra.",
  );
  add(
    "fiber",
    "Cable de fibra óptica",
    "Cableado",
    Math.ceil(fiber.reduce((s, l) => s + l.length, 0)),
    "m",
    "Rutas de distribución; elegir tipo de fibra y cubierta conforme a distancia y emplazamiento.",
  );
  add(
    "copper-patch",
    "Latiguillo de cobre",
    "Cableado",
    copper.length * 2,
    "ud",
    "Dos extremos por enlace de cobre; longitud y categoría según montaje real.",
  );
  add(
    "sfp",
    "Transceptor óptico compatible",
    "Electrónica",
    fiber.filter((l) => !opticFor(plan, l.id)).length * 2,
    "ud",
    "Dos por enlace óptico; revisar velocidad, alcance, fibra y compatibilidad de ambos equipos.",
  );
  add(
    "optical-panel",
    "Terminación / panel óptico de rack",
    "Infraestructura",
    plan.devices.filter((d) => d.type === "rack").length,
    "ud",
    "Previsión por rack; completar conectores, bandejas, fusiones y capacidad al elegir el sistema óptico.",
  );
  add(
    "organizer",
    "Organizador de cableado",
    "Infraestructura",
    plan.devices.filter((d) => d.type === "rack").length,
    "ud",
    "Previsión mínima por rack; adaptar al montaje y ocupación.",
  );
  add(
    "ups",
    "SAI para rack",
    "Energía",
    plan.devices.filter((d) => d.type === "rack").length,
    "ud",
    "Cantidad preliminar por rack; potencia/autonomía sin dimensionar hasta conocer consumos y política del cliente.",
  );
  for (const model of modelsFor(plan))
    add(
      `model-${model.id}`,
      `${model.manufacturer} ${model.model}`,
      "Hardware seleccionado",
      plan.devices.filter((d) => modelFor(plan, d.id)?.id === model.id).length,
      "ud",
      `Ficha: ${model.source || "Datos introducidos por el usuario"}. ${model.notes}`,
    );
  for (const optic of OPTICAL_CATALOGUE)
    add(
      `optic-${optic.id}`,
      `${optic.manufacturer} ${optic.model}`,
      "Ópticas seleccionadas",
      fiber.filter((l) => opticFor(plan, l.id)?.id === optic.id).length * 2,
      "ud",
      `${optic.fiber} · ${optic.connector} · ${optic.reachM} m. Dos extremos por enlace.`,
    );
  return rows;
}

function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function estimateCost(plan: Plan): CostEstimate {
  const settings = budgetFor(plan);
  const lines = materialList(plan).map((line) => {
    const price = Object.hasOwn(settings.unitPrices, line.id)
      ? settings.unitPrices[line.id]
      : null;
    return {
      ...line,
      unitPrice: price,
      subtotal: price === null ? null : money(line.quantity * price),
    };
  });
  const materials = money(
    lines.reduce((sum, line) => sum + (line.subtotal ?? 0), 0),
  );
  const labor = money(settings.laborHours * settings.laborRate);
  const contingency = money(
    ((materials + labor) * settings.contingencyPercent) / 100,
  );
  const subtotal = money(materials + labor + contingency),
    tax = money((subtotal * settings.taxPercent) / 100),
    total = money(subtotal + tax);
  const missingPrices = lines.filter((line) => line.unitPrice === null).length;
  return {
    lines,
    materials,
    labor,
    contingency,
    subtotal,
    tax,
    total,
    missingPrices,
    complete: missingPrices === 0,
    settings,
  };
}

export function auditPlan(plan: Plan): Finding[] {
  const profile = profileFor(plan),
    findings: Finding[] = [];
  const add = (finding: Finding) => findings.push(finding);
  const devices = new Map(plan.devices.map((d) => [d.id, d]));
  const usedIPs = new Map<string, string>();
  for (const d of plan.devices) {
    if (d.ip) {
      const previous = usedIPs.get(d.ip);
      if (previous)
        add({
          id: `ip-${d.id}`,
          severity: "error",
          title: "Dirección IP duplicada",
          detail: `${d.label} y ${previous} utilizan ${d.ip}.`,
          recommendation:
            "Revisar el inventario y regenerar el direccionamiento.",
          deviceId: d.id,
          floor: d.floor,
        });
      usedIPs.set(d.ip, d.label);
    }
  }
  const adjacency = new Map(plan.devices.map((d) => [d.id, new Set<string>()]));
  for (const link of plan.links) {
    const a = devices.get(link.from),
      b = devices.get(link.to);
    if (!a || !b || a.id === b.id) {
      add({
        id: `endpoint-${link.id}`,
        severity: "error",
        title: "Enlace con extremos inválidos",
        detail: link.id,
        recommendation: "Restablecer la topología del proyecto.",
        linkId: link.id,
      });
      continue;
    }
    adjacency.get(a.id)!.add(b.id);
    adjacency.get(b.id)!.add(a.id);
    if (link.medium === "cat6") {
      const metres = pathLength(resolveLinkPath(plan, link));
      if (metres > 90)
        add({
          id: `copper-${link.id}`,
          severity: "error",
          title: "Trazado de cobre superior a 90 m",
          detail: `${a.label} → ${b.label}: ${metres.toFixed(1)} m de trazado, ${link.length} m presupuestados.`,
          recommendation:
            "Reubicar distribución o utilizar fibra y certificar el enlace permanente.",
          linkId: link.id,
          floor: b.floor,
        });
      else if (link.length > 90)
        add({
          id: `margin-${link.id}`,
          severity: "warning",
          title: "Margen de cobre próximo al límite",
          detail: `${link.id}: ${metres.toFixed(1)} m de ruta y ${link.length} m con reservas.`,
          recommendation:
            "Medir el recorrido real antes de comprar y certificar; la reserva no es una medición.",
          linkId: link.id,
          floor: b.floor,
        });
    }
  }
  const reached = new Set<string>(),
    queue = plan.devices
      .filter((d) => d.type === "router" || d.type === "firewall")
      .map((d) => d.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (reached.has(id)) continue;
    reached.add(id);
    queue.push(...(adjacency.get(id) ?? []));
  }
  for (const d of plan.devices)
    if (d.type !== "rack" && !reached.has(d.id))
      add({
        id: `isolated-${d.id}`,
        severity: "error",
        title: "Equipo sin camino al gateway",
        detail: d.label,
        recommendation: "Revisar enlaces y distribución antes de instalar.",
        deviceId: d.id,
        floor: d.floor,
      });
  for (const sw of plan.devices.filter((d) => d.type === "switch")) {
    if (modelFor(plan, sw.id)) continue;
    const links = plan.links.filter((l) => l.from === sw.id || l.to === sw.id),
      core = sw.id.startsWith("core-");
    const copper =
        links.filter((l) => l.medium === "cat6").length + (core ? 1 : 0),
      fiber = links.filter((l) => l.medium === "fiber").length;
    if (copper > (core ? profile.coreCopperPorts : profile.accessCopperPorts))
      add({
        id: `ports-${sw.id}`,
        severity: "error",
        title: "Puertos de cobre insuficientes",
        detail: `${sw.label}: ${copper} necesarios, ${core ? profile.coreCopperPorts : profile.accessCopperPorts} en el perfil.`,
        recommendation:
          "Elegir un switch con más puertos o redistribuir equipos; en el core se reserva un puerto técnico.",
        deviceId: sw.id,
        floor: sw.floor,
      });
    if (fiber > (core ? profile.coreFiberPorts : profile.accessFiberPorts))
      add({
        id: `fiber-${sw.id}`,
        severity: "error",
        title: "Uplinks ópticos insuficientes",
        detail: `${sw.label}: ${fiber} necesarios, ${core ? profile.coreFiberPorts : profile.accessFiberPorts} en el perfil.`,
        recommendation:
          "Elegir módulos/chasis con capacidad óptica suficiente y revisar los nombres de interfaz.",
        deviceId: sw.id,
        floor: sw.floor,
      });
    const aps = links
      .map((l) => devices.get(l.from === sw.id ? l.to : l.from))
      .filter((d) => d?.type === "ap").length;
    if (
      plan.brief.poe &&
      aps * profile.apWatts > profile.accessPoeBudgetWatts &&
      !core
    )
      add({
        id: `poe-${sw.id}`,
        severity: "error",
        title: "Presupuesto PoE insuficiente",
        detail: `${sw.label}: ${aps * profile.apWatts} W requeridos frente a ${profile.accessPoeBudgetWatts} W del perfil.`,
        recommendation:
          "Elegir presupuesto PoE adecuado y verificar estándar/potencia por puerto del hardware real.",
        deviceId: sw.id,
        floor: sw.floor,
      });
  }
  for (let floor = 0; floor < plan.brief.floors; floor++) {
    const hardware = plan.devices.filter((d) => d.floor === floor),
      endpoints = plan.links.filter(
        (l) => l.layer === "access" && devices.get(l.to)?.floor === floor,
      ).length;
    const units =
      hardware
        .filter((d) =>
          ["switch", "router", "firewall", "server"].includes(d.type),
        )
        .reduce(
          (n, d) =>
            n +
            (modelFor(plan, d.id)?.rackUnits ??
              (d.type === "server" ? profile.serverRackUnits : 1)),
          0,
        ) +
      Math.ceil((endpoints * (1 + plan.brief.growthPercent / 100)) / 24) +
      1;
    const capacity = hardware
      .filter((d) => d.type === "rack")
      .reduce(
        (n, r) => n + (modelFor(plan, r.id)?.rackCapacity ?? profile.rackUnits),
        0,
      );
    if (units > capacity)
      add({
        id: `rack-${floor}`,
        severity: "error",
        title: "Ocupación de rack excesiva",
        detail: `Planta ${floor + 1}: ${units} U preliminares, ${capacity} U disponibles.`,
        recommendation:
          "Aumentar capacidad o redistribuir; añadir dimensiones reales, ventilación y autonomía del SAI.",
        floor,
      });
  }
  if (!plan.brief.redundancy)
    add({
      id: "single-core",
      severity: "warning",
      title: "Distribución sin redundancia",
      detail: "Cada switch de acceso depende de un uplink y un core.",
      recommendation:
        "Si el cliente necesita continuidad, diseñar caminos y equipamiento redundantes.",
    });
  add({
    id: "gateway-spof",
    severity: "info",
    title: "Gateway y WAN únicos",
    detail:
      "La propuesta no incluye dos gateways, doble operador ni conmutación de servicios.",
    recommendation:
      "Definir RTO/RPO y tolerancia a fallos con el cliente antes de exigir alta disponibilidad.",
  });
  add({
    id: "profile-assumptions",
    severity: "info",
    title: "Perfil técnico pendiente de contraste",
    detail:
      "Puertos, PoE y unidades de rack son hipótesis editables; no datos certificados de un modelo comprado.",
    recommendation:
      "Sustituirlas por especificaciones de fabricante antes de aprobar el proyecto.",
  });
  if (plan.brief.wifi)
    add({
      id: "rf-pending",
      severity: "warning",
      title: "Validación de cobertura Wi-Fi pendiente",
      detail: plan.measurements?.length
        ? `${plan.measurements.length} mediciones importadas; comprueba vigencia, representatividad y resultados del modelo antes de aceptar cobertura.`
        : `${plan.devices.filter((d) => d.type === "ap").length} AP colocados; todavía no hay mediciones de campo importadas.`,
      recommendation:
        "Calibrar plano, materiales, clientes, canales y potencias; contrastar predicciones con medidas reales.",
    });
  if (estimateCost(plan).missingPrices)
    add({
      id: "quotes-pending",
      severity: "warning",
      title: "Presupuesto con partidas sin cotizar",
      detail: `${estimateCost(plan).missingPrices} partidas no tienen precio introducido.`,
      recommendation:
        "Solicitar ofertas del hardware y completar precios y mano de obra; un subtotal parcial no es el coste final.",
    });
  findings.push(...hardwareFindings(plan));
  return findings.sort(
    (a, b) =>
      ({ error: 0, warning: 1, info: 2 })[a.severity] -
      { error: 0, warning: 1, info: 2 }[b.severity],
  );
}

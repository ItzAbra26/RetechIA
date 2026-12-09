import type {
  HardwareModel,
  HardwareSelection,
  OpticalModel,
  Plan,
} from "./types";
const verifiedAt = "2026-12-09";
export const HARDWARE_CATALOGUE: HardwareModel[] = [
  {
    id: "mikrotik-rb5009",
    manufacturer: "MikroTik",
    model: "RB5009UG+S+IN",
    types: ["router", "firewall"],
    source: "https://mikrotik.com/product/rb5009ug_s_in",
    verifiedAt,
    dimensionsMm: [220, 125, 22],
    maxWatts: 25,
    rackUnits: 1,
    poeBudgetWatts: 0,
    ports: [
      { connector: "RJ45", count: 7, speedsGbps: [0.01, 0.1, 1] },
      { connector: "RJ45", count: 1, speedsGbps: [0.1, 1, 2.5] },
      { connector: "SFP+", count: 1, speedsGbps: [1, 10] },
    ],
    notes:
      "RouterOS 7. PoE de entrada; no alimenta AP. Montaje en rack mediante accesorios. El consumo máximo incluye accesorios; no es una medida de carga real.",
  },
  {
    id: "mikrotik-crs328",
    manufacturer: "MikroTik",
    model: "CRS328-24P-4S+RM",
    types: ["switch"],
    source: "https://mikrotik.com/product/crs328_24p_4s_rm",
    verifiedAt,
    dimensionsMm: [443, 300, 44],
    maxWatts: 44,
    rackUnits: 1,
    poeBudgetWatts: 450,
    ports: [
      {
        connector: "RJ45",
        count: 24,
        speedsGbps: [0.01, 0.1, 1],
        poe: "at",
        wattsPerPort: 30,
      },
      { connector: "SFP+", count: 4, speedsGbps: [1, 10] },
    ],
    notes:
      "RouterOS/SwOS. 44 W sin cargas PoE, 494 W máximos con cargas. Presupuesto PoE: 3 grupos de 8 puertos, 150 W por grupo; el total no elimina ese límite.",
  },
  {
    id: "ubiquiti-u6-plus",
    manufacturer: "Ubiquiti",
    model: "U6+",
    types: ["ap"],
    source: "https://techspecs.ui.com/unifi/wifi/u6-plus",
    verifiedAt,
    dimensionsMm: [160, 160, 33],
    maxWatts: 9,
    rackUnits: 0,
    poeBudgetWatts: 0,
    ports: [{ connector: "RJ45", count: 1, speedsGbps: [0.01, 0.1, 1] }],
    wifi: {
      bands: ["2.4", "5"],
      gainDbi: 5.4,
      maxTxDbm: 23,
      streams: 2,
      maxWidthMHz: 160,
    },
    notes:
      "Wi-Fi 6, 2×2 por banda, uplink 1 GbE, alimentación PoE 44–57 V. Ganancia indicada: 5 GHz; en 2,4 GHz es 3 dBi. Gestión mediante UniFi Network. Sin radio de 6 GHz.",
  },
];
export const OPTICAL_CATALOGUE: OpticalModel[] = [
  {
    id: "mikrotik-s85dlc03d",
    manufacturer: "MikroTik",
    model: "S+85DLC03D",
    source: "https://mikrotik.com/product/Splus85DLC03D",
    slot: "SFP+",
    speedsGbps: [1, 10],
    fiber: "OM3",
    connector: "LC duplex",
    wavelengthNm: 850,
    reachM: 300,
    watts: 0.9,
    notes:
      "Alcance de 300 m sobre OM3. Verificar compatibilidad y versión de firmware del equipo anfitrión; se requieren dos transceptores por enlace.",
  },
];
export const emptyHardware = (): HardwareSelection => ({
  assignments: [],
  optics: [],
  customModels: [],
});
export function modelsFor(plan: Plan) {
  return [...HARDWARE_CATALOGUE, ...(plan.hardware?.customModels || [])];
}
export function modelFor(plan: Plan, deviceId: string) {
  const selection = plan.hardware?.assignments.find(
    (a) => a.deviceId === deviceId,
  );
  return selection
    ? modelsFor(plan).find((m) => m.id === selection.modelId)
    : undefined;
}
export function opticFor(plan: Plan, linkId: string) {
  return OPTICAL_CATALOGUE.find(
    (m) =>
      m.id === plan.hardware?.optics.find((a) => a.linkId === linkId)?.modelId,
  );
}
export function validateHardware(
  selection: HardwareSelection,
  plan: Plan,
): HardwareSelection {
  const all = [...HARDWARE_CATALOGUE, ...selection.customModels],
    ids = new Set(all.map((m) => m.id));
  if (
    ids.size !== all.length ||
    new Set(selection.assignments.map((a) => a.deviceId)).size !==
      selection.assignments.length ||
    new Set(selection.optics.map((a) => a.linkId)).size !==
      selection.optics.length
  )
    throw new Error("Hay modelos o asignaciones duplicadas en el catálogo.");
  for (const a of selection.assignments) {
    const d = plan.devices.find((d) => d.id === a.deviceId),
      m = all.find((m) => m.id === a.modelId);
    if (!d || !m || !m.types.includes(d.type))
      throw new Error("Un modelo no corresponde al equipo asignado.");
  }
  for (const o of selection.optics)
    if (
      !plan.links.some((l) => l.id === o.linkId && l.medium === "fiber") ||
      !OPTICAL_CATALOGUE.some((m) => m.id === o.modelId)
    )
      throw new Error(
        "La selección óptica no corresponde a un enlace de fibra.",
      );
  return selection;
}
export function modelPortCount(
  model: HardwareModel | undefined,
  optical = false,
) {
  return model?.ports
    .filter((p) => (p.connector !== "RJ45") === optical)
    .reduce((n, p) => n + p.count, 0);
}
export function hardwareFindings(plan: Plan) {
  const findings: {
    id: string;
    severity: "error" | "warning" | "info";
    title: string;
    detail: string;
    recommendation: string;
    deviceId?: string;
    linkId?: string;
    floor?: number;
  }[] = [];
  for (const d of plan.devices) {
    const m = modelFor(plan, d.id);
    if (!m) continue;
    const links = plan.links.filter((l) => l.from === d.id || l.to === d.id);
    for (const optical of [false, true]) {
      const needed = links.filter(
          (l) => (l.medium === "fiber") === optical,
        ).length,
        available = modelPortCount(m, optical)!;
      if (needed > available)
        findings.push({
          id: `model-ports-${d.id}-${optical}`,
          severity: "error",
          title: "El modelo no tiene suficientes interfaces",
          detail: `${d.label} · ${m.model}: ${needed} enlaces ${optical ? "ópticos" : "RJ45"} para ${available} interfaces.`,
          recommendation: "Seleccionar otro modelo o redistribuir enlaces.",
          deviceId: d.id,
          floor: d.floor,
        });
    }
    if (
      d.type === "ap" &&
      m.wifi &&
      !m.wifi.bands.includes(plan.rf?.band || "5")
    )
      findings.push({
        id: `model-radio-${d.id}`,
        severity: "error",
        title: "Banda no disponible en el AP",
        detail: `${m.model} no incorpora radio de ${plan.rf?.band} GHz.`,
        recommendation: "Cambiar de banda o seleccionar un AP compatible.",
        deviceId: d.id,
        floor: d.floor,
      });
    if (d.type === "switch" && plan.brief.poe) {
      const load = links
        .flatMap((l) =>
          plan.devices.filter(
            (a) =>
              a.type === "ap" && a.id === (l.from === d.id ? l.to : l.from),
          ),
        )
        .reduce(
          (n, a) =>
            n +
            (modelFor(plan, a.id)?.maxWatts ?? plan.engineering?.apWatts ?? 18),
          0,
        );
      if (load > m.poeBudgetWatts)
        findings.push({
          id: `model-poe-${d.id}`,
          severity: "error",
          title: "El modelo supera su presupuesto PoE",
          detail: `${load} W de AP frente a ${m.poeBudgetWatts} W disponibles.`,
          recommendation:
            "Redistribuir alimentación o añadir inyectores compatibles.",
          deviceId: d.id,
          floor: d.floor,
        });
    }
    const rack = plan.devices.find(
        (r) => r.type === "rack" && r.floor === d.floor,
      ),
      rackModel = rack && modelFor(plan, rack.id);
    if (
      m.rackUnits &&
      rackModel &&
      m.dimensionsMm[1] > rackModel.dimensionsMm[1]
    )
      findings.push({
        id: `model-depth-${d.id}`,
        severity: "error",
        title: "Profundidad del rack insuficiente",
        detail: `${m.model}: ${m.dimensionsMm[1]} mm; rack: ${rackModel.dimensionsMm[1]} mm exteriores.`,
        recommendation:
          "Elegir un rack con profundidad útil y margen para conectores.",
        deviceId: d.id,
        floor: d.floor,
      });
  }
  for (const l of plan.links.filter((l) => l.medium === "fiber")) {
    const optic = opticFor(plan, l.id);
    if (!optic) continue;
    if (l.length > optic.reachM)
      findings.push({
        id: `optic-reach-${l.id}`,
        severity: "error",
        title: "Alcance óptico insuficiente",
        detail: `${l.length} m previstos; ${optic.model}: ${optic.reachM} m sobre ${optic.fiber}.`,
        recommendation: "Elegir otra óptica y fibra.",
        linkId: l.id,
      });
    for (const endpoint of [l.from, l.to]) {
      const model = modelFor(plan, endpoint);
      if (!model) {
        findings.push({
          id: `optic-unknown-${l.id}-${endpoint}`,
          severity: "warning",
          title: "Compatibilidad óptica sin comprobar",
          detail: `Falta el modelo del extremo ${endpoint}.`,
          recommendation:
            "Asignar ambos modelos y revisar la matriz del fabricante.",
          linkId: l.id,
        });
        continue;
      }
      if (
        !model.ports.some(
          (p) =>
            p.connector === optic.slot &&
            p.speedsGbps.some((s) => optic.speedsGbps.includes(s)),
        )
      )
        findings.push({
          id: `optic-slot-${l.id}-${endpoint}`,
          severity: "error",
          title: "Óptica incompatible con la interfaz",
          detail: `${model.model} no dispone de ${optic.slot} a una velocidad admitida por ${optic.model}.`,
          recommendation:
            "Elegir una óptica y puerto compatibles en ambos extremos.",
          linkId: l.id,
        });
    }
  }
  return findings;
}

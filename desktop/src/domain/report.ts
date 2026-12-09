import type { Plan } from "./types";
import { validatePlan } from "./schema";
import { auditPlan, estimateCost, profileFor } from "./engineering";
import { resolveLinkPath } from "./routes";
import {
  measurementComparison,
  measurementIsCurrent,
  predictCoverage,
  rfSettingsFor,
} from "./rf";
import { RF_COLOR_STOPS, rssiColor } from "./rf-colors";
import { roomPath, boundaryPath } from "./geometry";
import {
  floorBoundary,
  resolveWalls,
  wallPoint,
  WALL_MATERIALS,
} from "./architecture";

export const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const e = escapeHtml;
function money(value: number, currency: string) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(
    value,
  );
}
function architectureSvg(plan: Plan, floor: number) {
  return (
    `<path d="${boundaryPath(floorBoundary(plan, floor))}" fill="none" fill-rule="evenodd" stroke="#7c8fa9" stroke-width=".14"/>` +
    resolveWalls(plan)
      .filter((w) => w.floor === floor && w.enabled)
      .map(
        (w) =>
          `<g><line x1="${w.start[0]}" y1="${w.start[1]}" x2="${w.end[0]}" y2="${w.end[1]}" stroke="${WALL_MATERIALS[w.material].color}" stroke-width="${w.thickness}"/>${w.openings
            .map((o) => {
              const a = wallPoint(w, o.offset),
                b = wallPoint(w, o.offset + o.width);
              return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${o.type === "window" ? "#6cadd2" : "#fff"}" stroke-width="${w.thickness + 0.035}"/>`;
            })
            .join("")}</g>`,
      )
      .join("")
  );
}
export function floorSvg(plan: Plan, floor: number): string {
  const w = plan.brief.width,
    d = plan.brief.depth,
    fs = Math.max(0.6, w / 90),
    devices = plan.devices.filter((device) => device.floor === floor),
    byId = new Map(plan.devices.map((device) => [device.id, device]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${w + 4} ${d + 4}" role="img" aria-label="Plano de la planta ${floor + 1}"><rect x="0" y="0" width="${w}" height="${d}" fill="#f7f9fc" stroke="#cbd5e1" stroke-width=".12"/>${plan.design.rooms
    .filter((r) => r.floor === floor)
    .map(
      (r) =>
        `<g><path d="${roomPath(r)}" fill-rule="evenodd" fill="${r.type === "server" ? "#e8efff" : r.type === "office" ? "#f2f6fd" : "#f3f4f6"}" stroke="#adbad0" stroke-width=".08"/><text x="${r.x + 0.25}" y="${r.z + fs + 0.2}" font-family="Arial,sans-serif" font-size="${fs}" fill="#586b89">${e(r.name.length > Math.floor(r.width / (fs * 0.52)) ? r.name.slice(0, Math.max(3, Math.floor(r.width / (fs * 0.52)) - 1)) + "…" : r.name)}</text></g>`,
    )
    .join("")}${architectureSvg(plan, floor)}${plan.links
    .filter(
      (l) =>
        byId.get(l.from)?.floor === floor && byId.get(l.to)?.floor === floor,
    )
    .map(
      (link) =>
        `<polyline points="${resolveLinkPath(plan, link)
          .map((p) => `${p[0]},${p[2]}`)
          .join(
            " ",
          )}" fill="none" stroke="${link.medium === "fiber" ? "#4263eb" : "#3faab7"}" stroke-width=".06" opacity=".65"/>`,
    )
    .join(
      "",
    )}${devices.map((device) => `<g><rect x="${device.x - 0.22}" y="${device.z - 0.22}" width=".44" height=".44" rx=".06" fill="${device.type === "computer" ? "#4263eb" : device.type === "ap" ? "#16a6af" : device.type === "server" ? "#273e61" : "#7990ac"}"/><title>${e(device.label)} ${e(device.ip)}</title></g>`).join("")}<text x="${w / 2}" y="${d + 1.2}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fs}" fill="#64748b">${w} × ${d} m · Posiciones y rutas previstas</text></svg>`;
}

/** A bounded vector map: at most 2500 predicted cells and 500 observation symbols per floor. */
export function coverageSvg(plan: Plan, floor: number): string {
  const prediction = predictCoverage(plan, floor);
  const w = plan.brief.width,
    d = plan.brief.depth;
  const radius = Math.max(0.18, Math.max(w, d) / 180);
  const observations = (plan.measurements ?? []).filter(
    (row) => row.floor === floor && measurementIsCurrent(row, plan),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${w + 2} ${d + 2}" role="img" aria-label="Predicción de señal Wi-Fi de la planta ${floor + 1}"><rect width="${w}" height="${d}" fill="#f1f5f9"/>${prediction.apCount ? prediction.cells.map((cell) => `<rect x="${cell.x}" y="${cell.z}" width="${cell.width}" height="${cell.depth}" fill="${rssiColor(cell.rssiDbm)}"/>`).join("") : ""}${plan.design.rooms
    .filter((room) => room.floor === floor)
    .map(
      (room) =>
        `<path d="${roomPath(room)}" fill="none" stroke="#64748b" stroke-width=".09"/>`,
    )
    .join("")}${plan.devices
    .filter((device) => device.type === "ap" && device.floor === floor)
    .map(
      (ap) =>
        `<g><circle cx="${ap.x}" cy="${ap.z}" r="${radius * 2}" fill="#fff" stroke="#1e40af" stroke-width=".15"/><text x="${ap.x}" y="${ap.z + radius * 0.6}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${radius * 1.8}" fill="#1e40af">AP</text><title>${e(ap.label)}</title></g>`,
    )
    .join("")}${observations
    .slice(0, 500)
    .map(
      (row) =>
        `<circle cx="${row.x}" cy="${row.z}" r="${radius}" fill="#111827" stroke="#fff" stroke-width="${radius / 3}"><title>${e(row.source)} · ${row.rssiDbm} dBm</title></circle>`,
    )
    .join("")}</svg>`;
}

function coverageReport(plan: Plan): string {
  if (!plan.brief.wifi && !plan.measurements?.length) return "";
  const settings = rfSettingsFor(plan),
    comparison = measurementComparison(plan);
  const metric = (value: number | null) =>
    value === null ? "Sin datos" : `${value.toFixed(1)} dB`;
  return `<section class="page"><h2>Anexo · Cobertura Wi-Fi</h2><p>Modelo preliminar de pérdidas por distancia con materiales de muro, aberturas y forjados. Los colores representan predicción RSSI del AP con mayor señal en cada celda; no tráfico medido ni capacidad garantizada.</p><table><thead><tr><th>Parámetro del modelo</th><th>Valor</th></tr></thead><tbody>${[
    ["Banda / potencia", `${settings.band} GHz / ${settings.txPowerDbm} dBm`],
    [
      "Exponente de pérdida / pared / forjado",
      `${settings.pathLossExponent} / ${settings.wallLossDb} dB / ${settings.floorLossDb} dB`,
    ],
    [
      "Altura AP / receptor",
      `${settings.apHeight} m / ${settings.receiverHeight} m`,
    ],
    [
      "Objetivo de señal / paso solicitado",
      `${settings.targetDbm} dBm / ${settings.gridStep} m`,
    ],
    [
      "Ajuste de calibración aplicado",
      `${settings.calibrationOffsetDb.toFixed(1)} dB`,
    ],
    [
      "Mediciones comparables / desactualizadas",
      `${comparison.validCount} / ${comparison.staleCount}`,
    ],
    [
      "Error medio absoluto / error cuadrático medio",
      `${metric(comparison.mae)} / ${metric(comparison.rmse)}`,
    ],
  ]
    .map(
      (row) => `<tr>${row.map((cell) => `<td>${e(cell)}</td>`).join("")}</tr>`,
    )
    .join(
      "",
    )}</tbody></table><p class="notes">Los errores se calculan sobre las mediciones comparables importadas y el modelo actual. Pueden incluir datos usados para calibrar; no constituyen una validación independiente ni una garantía de precisión. Para calibrar, la interfaz separa aproximadamente un quinto de las observaciones para contraste. Cambiar banda o posición del AP invalida las observaciones afectadas para la comparación.</p><p>No se modelan interferencias, ruido, canales, antenas, materiales individuales, ocupación ni rendimiento. Todos los AP usan el mismo perfil de radio. La señal entre plantas es una aproximación. La superficie contabilizada es el rectángulo completo del edificio, incluidos espacios fuera de las salas.</p><p class="muted">Referencia conceptual: ITU-R P.1238 (itu.int/rec/R-REC-P.1238/en). Este motor simplificado no implementa ni certifica todas las condiciones de esa recomendación. Los archivos analisis-wifi.json y mediciones-wifi.csv conservan los resultados y observaciones completos.</p></section>${Array.from(
    { length: plan.brief.floors },
    (_, floor) => {
      const prediction = predictCoverage(plan, floor);
      const observations = (plan.measurements ?? []).filter(
        (row) => row.floor === floor && measurementIsCurrent(row, plan),
      );
      return `<section class="page rf-report"><h2>Wi-Fi · Planta ${floor + 1}</h2><p>${prediction.coveragePercent === null ? "Sin AP: no hay predicción disponible." : `${prediction.coveragePercent.toFixed(1)}% de la superficie prevista alcanza ${settings.targetDbm} dBm. Paso efectivo ${prediction.step.toFixed(2)} m; ${prediction.cells.length} celdas.`} Banda ${settings.band} GHz.</p>${coverageSvg(plan, floor)}<div class="legend">${RF_COLOR_STOPS.map((stop) => `<span><b style="background:${stop.color}"></b>${stop.value} dBm</span>`).join("")}</div><p class="muted">Colores saturados por debajo de −100 y por encima de −30 dBm. Círculo AP: posición prevista en esta planta; puntos negros: observaciones comparables importadas (${Math.min(500, observations.length)} de ${observations.length} representadas). La predicción también contempla AP de otras plantas. El porcentaje es estimado, no medido.</p></section>`;
    },
  ).join("")}`;
}

export function buildReportHtml(input: Plan): string {
  const p = validatePlan(input),
    findings = auditPlan(p),
    cost = estimateCost(p),
    profile = profileFor(p),
    m = (n: number) => money(n, cost.settings.currency);
  const table = (headers: string[], rows: (string | number)[][]) =>
    `<table><thead><tr>${headers.map((h) => `<th scope="col">${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${e(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none'"><title>${e(p.brief.name)} - Dossier de red</title><style>
  @page{size:A4;margin:16mm 14mm 18mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,"Segoe UI",sans-serif;color:#334155;font-size:9pt;line-height:1.5}h1,h2,h3,p{margin:0}h1{font-size:32pt;line-height:1.15;letter-spacing:-1pt;color:#182d50;margin:18mm 0 8mm}h2{font-size:20pt;letter-spacing:-.5pt;color:#233c60;margin:0 0 5mm}h3{font-size:11pt;color:#385174;margin:5mm 0 3mm}p{margin-bottom:4mm}.brand{color:#4263eb;font-weight:700;font-size:17pt;letter-spacing:-.7pt}.eyebrow{color:#93a3b8;font-size:7pt;letter-spacing:1.8pt;text-transform:uppercase;margin-top:6mm}.lead{font-size:12pt;color:#7c8da7;max-width:150mm;line-height:1.7}.cover{page-break-after:always;min-height:245mm;position:relative}.cover-meta{display:grid;grid-template-columns:1fr 1fr;gap:5mm;margin:12mm 0}.cover-meta div{border:1px solid #e1e8f3;padding:5mm;border-radius:2mm}.cover-meta small{display:block;font-size:7pt;color:#91a0b6;margin-bottom:1mm}.cover-meta b{font-size:13pt;color:#49688f}.scope{background:#f1f5ff;border-left:3px solid #4263eb;padding:5mm;margin-top:10mm;color:#6d819f}.page{page-break-before:always}.section{margin-bottom:7mm}table{border-collapse:collapse;width:100%;margin:4mm 0 7mm;font-size:8pt;table-layout:fixed}th{background:#eff3fa;color:#7488a6;font-size:7pt;text-align:left;padding:2.5mm 2mm;border-bottom:1px solid #dfe6f2}td{padding:2.5mm 2mm;vertical-align:top;border-bottom:1px solid #e9eef6;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}svg{display:block;width:100%;max-height:165mm;margin:6mm auto;background:#fafcff;border:1px solid #e5ebf4;border-radius:2mm}.legend{display:flex;gap:5mm;flex-wrap:wrap;font-size:7pt;color:#7f91ac;margin:3mm 0}.legend b{display:inline-block;width:2mm;height:2mm;margin-right:1mm}.finding{border-left:2px solid #a2b2ca;padding:3mm 4mm;margin-bottom:3mm;background:#f7f9fc;break-inside:avoid}.finding.error{border-color:#cb6876}.finding.warning{border-color:#d4a54f}.finding strong{color:#425a7d}.finding small{color:#8ea0ba}.finding p{margin:1mm 0;font-size:8pt}.muted{color:#8c9cb4;font-size:8pt}.summary{display:flex;gap:5mm;margin:6mm 0}.summary div{flex:1;padding:4mm;background:#f6f8fc;border:1px solid #e4eaf4}.summary b{font-size:18pt;display:block;color:#4263eb}.summary span{font-size:7pt;color:#90a0b8}.totals{margin-left:auto;width:90mm;border-top:2px solid #4263eb;padding-top:4mm}.totals div{display:flex;justify-content:space-between;padding:1.8mm 0}.totals .grand{font-weight:700;color:#4263eb;border-top:1px solid #dfe7f5;margin-top:2mm;padding-top:3mm}.notes{font-size:8pt;color:#7f91ad;padding:4mm;background:#f7f9fc;border:1px solid #e7edf5}.footer-note{font-size:7pt;color:#a2adc0;margin-top:6mm}ul{padding-left:5mm}li{margin-bottom:2mm}code{font-family:Consolas,monospace;font-size:7pt}
  h2,h3{break-after:avoid}.review .finding{padding:2mm 3mm;margin-bottom:2mm}.review .finding p{line-height:1.4;margin:.7mm 0}.review .summary{margin:4mm 0}.review .summary div{padding:3mm}.review td{padding:2mm}.budget-report table{font-size:7.7pt}.budget-report td{padding:2mm;line-height:1.35}.budget-report th:first-child,.budget-report td:first-child{width:48%}.inventory-report th:first-child,.inventory-report td:first-child{width:36%}.inventory-report th:nth-child(3),.inventory-report td:nth-child(3){width:8%}.inventory-report th:nth-child(4),.inventory-report td:nth-child(4){width:23%}.inventory-report th:last-child,.inventory-report td:last-child{width:9%}
  </style></head><body><section class="cover"><div class="brand">retech.ia <span style="font-size:8pt;letter-spacing:2pt;color:#a3aec1">NETWORK STUDIO</span></div><div class="eyebrow">Dossier de planificación de red</div><h1>${e(p.brief.name)}</h1><p class="lead">Del espacio a la infraestructura: distribución prevista, direccionamiento, materiales, presupuesto y comprobaciones técnicas.</p><div class="cover-meta"><div><small>EDIFICIO</small><b>${p.brief.floors} plantas · ${p.brief.width * p.brief.depth * p.brief.floors} m²</b></div><div><small>ALCANCE</small><b>${p.devices.filter((d) => d.type === "computer").length} puestos · ${p.subnets.length} segmentos</b></div><div><small>ORIGEN DE LA DISTRIBUCIÓN</small><b>${p.source === "ai" ? "Asistida por IA" : "Diseño local"}</b></div><div><small>RED PRIVADA</small><b>${e(p.brief.baseNetwork)}</b></div></div><div class="scope"><b>Estado de la propuesta</b><p>Diseño preliminar sujeto a revisión con planos, mediciones y especificaciones reales. ${cost.complete ? "Todas las partidas tienen precios introducidos." : `Presupuesto parcial: ${cost.missingPrices} partidas sin cotizar.`} Las comprobaciones implementadas no certifican una instalación.</p></div><p class="footer-note">Proyecto ${e(p.id)}<br>Fecha de creación ${e(p.createdAt)}<br>Informe generado ${e(new Date().toISOString())}</p></section>
  <section><h2>01 · Requisitos y decisiones</h2><p>${e(p.brief.description)}</p><p>${e(p.brief.notes)}</p><h3>Configuración solicitada</h3>${table(
    ["Parámetro", "Valor"],
    [
      ["Dimensiones de planta", `${p.brief.width} × ${p.brief.depth} m`],
      ["Crecimiento", `${p.brief.growthPercent}%`],
      ["Internet previsto", `${p.brief.internetMbps} Mbps`],
      ["Servidores", p.brief.serverCount],
      [
        "Wi-Fi",
        p.brief.wifi
          ? `${p.brief.accessPointsPerFloor} AP por planta`
          : "No solicitado",
      ],
      ["Alimentación PoE", p.brief.poe ? "Sí" : "No"],
      ["Doble core", p.brief.redundancy ? "Sí" : "No"],
    ],
  )}<h3>Departamentos</h3>${table(
    ["Departamento", "Planta", "Puestos"],
    p.brief.departments.map((d) => [d.name, d.floor + 1, d.hosts]),
  )}<h3>Hipótesis de la distribución</h3><ul>${p.design.assumptions.map((a) => `<li>${e(a)}</li>`).join("")}</ul>${
    p.floorPlanReferences?.length
      ? `<h3>Planos de referencia</h3>${table(
          ["Archivo", "Planta / página", "Referencia de escala"],
          p.floorPlanReferences.map((r) => [
            r.name,
            `${r.floor + 1} / ${r.page ?? "imagen"}`,
            r.reference,
          ]),
        )}<p class="muted">Los archivos originales no se incluyen en este informe. El modelo usa habitaciones rectangulares; confirmar la escala y los elementos interpretados.</p>`
      : ""
  }</section>
  <section class="page review"><h2>02 · Revisión técnica</h2><p>Controles sobre la topología, rutas y perfil introducido. Los avisos abiertos deben revisarse antes de aprobar la instalación.</p><div class="summary">${(["error", "warning", "info"] as const).map((s, i) => `<div><b>${findings.filter((f) => f.severity === s).length}</b><span>${["Errores", "Avisos", "Supuestos"][i]}</span></div>`).join("")}</div>${findings.map((f) => `<div class="finding ${f.severity}"><small>${f.severity === "error" ? "ERROR" : f.severity === "warning" ? "AVISO" : "ALCANCE"}${f.floor !== undefined ? ` · Planta ${f.floor + 1}` : ""}</small><br><strong>${e(f.title)}</strong><p>${e(f.detail)}</p><p>Acción: ${e(f.recommendation)}</p></div>`).join("")}<h3>Perfil de hardware utilizado</h3>${table(
    ["Hipótesis", "Valor"],
    [
      ["Puertos cobre acceso", profile.accessCopperPorts],
      ["Uplinks ópticos acceso", profile.accessFiberPorts],
      [
        "Puertos cobre / fibra core",
        `${profile.coreCopperPorts} / ${profile.coreFiberPorts}`,
      ],
      [
        "Presupuesto PoE / AP",
        `${profile.accessPoeBudgetWatts} W / ${profile.apWatts} W`,
      ],
      [
        "Capacidad rack / servidor",
        `${profile.rackUnits} U / ${profile.serverRackUnits} U`,
      ],
    ],
  )}</section>
  ${Array.from(
    { length: p.brief.floors },
    (_, floor) =>
      `<section class="page"><div class="eyebrow">Plano de distribución previsto</div><h2>03.${floor + 1} · Planta ${floor + 1}</h2><p class="muted">Coordenadas en metros. Representación conceptual; los dispositivos son símbolos y no huellas verificadas del hardware.</p>${floorSvg(p, floor)}<div class="legend"><span><b style="background:#4263eb"></b>Ordenador</span><span><b style="background:#16a6af"></b>AP</span><span><b style="background:#273e61"></b>Servidor</span><span><b style="background:#7990ac"></b>Distribución / rack</span></div>${table(
        ["Sala / zona", "Coordenadas X, Z", "Dimensiones"],
        p.design.rooms
          .filter((r) => r.floor === floor)
          .map((r) => [
            r.name,
            `${r.x.toFixed(2)}, ${r.z.toFixed(2)} m`,
            `${r.width.toFixed(2)} × ${r.depth.toFixed(2)} m`,
          ]),
      )}<p class="muted">Las conexiones entre plantas se detallan en cableado.csv y rutas-cableado.json. Las rutas de este plano muestran los enlaces cuyos dos extremos están en esta planta.</p></section>`,
  ).join("")}
  <section class="page"><h2>04 · Segmentación y direccionamiento</h2>${table(
    ["Segmento", "VLAN", "Subred", "Gateway", "Capacidad"],
    p.subnets.map((s) => [
      s.department,
      s.vlan,
      `${s.networkAddress}/${s.cidr}`,
      s.gateway,
      `${s.usableHosts} hosts`,
    ]),
  )}<p class="notes">La primera dirección utilizable es el gateway. Las IP de los puestos son propuestas para reservas DHCP que se completan con MAC reales. Gestión y servidores se mantienen separados. Consultar los archivos de configuración y comprobar interfaces, firmware y política de acceso.</p><h3>Protocolos previstos</h3>${table(
    ["Servicio", "Protocolo / referencia"],
    [
      ["Segmentación", "IEEE 802.1Q"],
      ["Prevención de bucles", "MSTP / RSTP"],
      ["Direccionamiento dinámico", "DHCP UDP 67/68"],
      ["Resolución de nombres", "DNS UDP/TCP 53"],
      ["Archivos, si hay servidor", "SMB3 TCP 445"],
      ["Administración", "SSH desde gestión; APIs deshabilitadas por defecto"],
    ],
  )}</section>
  <section class="page budget-report"><h2>05 · Materiales y presupuesto</h2><p>${cost.complete ? "Estimación con todos los precios introducidos." : `Presupuesto parcial: ${cost.missingPrices} partidas sin precio. El total excluye esos costes y no es una oferta completa.`} Moneda ${e(cost.settings.currency)}. Precios manuales; no se han consultado precios de mercado ni convertido divisas.</p>${table(
    ["Material / equipo", "Cantidad", "Precio unitario", "Importe"],
    cost.lines.map((line) => [
      line.name,
      `${line.quantity} ${line.unit}`,
      line.unitPrice === null ? "Sin cotizar" : m(line.unitPrice),
      line.subtotal === null ? "Sin cotizar" : m(line.subtotal),
    ]),
  )}<div class="totals">${[
    ["Material cotizado", m(cost.materials)],
    ["Mano de obra", m(cost.labor)],
    ["Contingencia", m(cost.contingency)],
    ["Impuestos", m(cost.tax)],
  ]
    .map(([name, value]) => `<div><span>${name}</span><b>${value}</b></div>`)
    .join(
      "",
    )}<div class="grand"><span>${cost.complete ? "Total estimado" : "Total parcial"}</span><b>${m(cost.total)}</b></div></div><h3>Condiciones</h3><p>${cost.settings.laborHours} h × ${m(cost.settings.laborRate)}/h; contingencia ${cost.settings.contingencyPercent}%; impuestos ${cost.settings.taxPercent}%.</p><p>${e(cost.settings.notes) || "Sin notas de proveedor o procedencia de precios."}</p><p class="notes">La lista contempla cantidades del diseño y reservas indicadas, no modelos de fabricante seleccionados. SAI, ópticas, licencias, conectores y requisitos de obra se completan tras elegir equipos y medir el emplazamiento.</p></section>
  <section class="page inventory-report"><h2>06 · Inventario de instalación</h2>${table(
    ["Equipo / identificador", "Tipo", "Planta", "IP", "VLAN"],
    p.devices.map((d) => [
      `${d.label}\n${d.id}`,
      d.type,
      d.floor + 1,
      d.ip ?? "Sin IP",
      d.vlan ?? "-",
    ]),
  )}</section>
  ${coverageReport(p)}
  <section class="page"><h2>07 · Entrega y aceptación</h2><p>La exportación de instalación contiene proyecto editable, inventarios CSV, subredes, puertos, cableado, rutas 3D y plantillas RouterOS/Cisco. El informe resume el proyecto, no sustituye esos archivos.</p><ul>${["Verificar distribución y cotas con el plano y la visita a obra.", "Confirmar modelos, firmware, consumos, dimensiones, interfaces y MAC.", "Resolver los errores y avisos técnicos abiertos.", "Completar partidas sin cotizar y acordar alcance económico.", "Probar configuraciones en laboratorio y guardar copia de seguridad.", "Certificar cobre/fibra y registrar resultados por enlace.", "Probar DHCP, DNS, segmentación, gestión y acceso a servicios.", "Medir cobertura/capacidad Wi-Fi y ajustar el diseño con datos reales.", "Probar recuperación de enlaces y servicios según requisitos de continuidad.", "Entregar documentación final, copias, contactos y mantenimiento."].map((text) => `<li>[ ] ${text}</li>`).join("")}</ul><h3>Referencias de alcance</h3><p class="muted">El criterio de 90 m para enlace permanente de cobre es una comprobación de diseño; la certificación se realiza con el método e instrumento apropiados. Referencia: Fluke Networks, Top 10 Cable Testing Mistakes (flukenetworks.com). Puertos, PoE y unidades de rack deben sustituirse por datos del fabricante.</p><p class="footer-note">ReTech.IA Network Studio · Proyecto ${e(p.id)} · La simulación visual no representa tráfico medido ni una evaluación RF certificada.</p></section></body></html>`;
}

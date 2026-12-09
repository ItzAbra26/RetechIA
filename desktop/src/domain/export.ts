import { rfSettingsFor, measurementComparison, predictCoverage } from "./rf";
import { auditPlan, estimateCost } from "./engineering";
import { buildReportHtml } from "./report";
import type { Device, ExportFile, Link, Plan } from "./types";
import { ipString, ipv4, validatePlan } from "./schema";
import { resolveLinkPath } from "./routes";
import { floorHeight, floorElevation, resolveWalls } from "./architecture";
import { modelFor, modelsFor, modelPortCount, opticFor } from "./catalogue";

const md = (v: unknown) =>
  String(v)
    .replace(/[|<>`]/g, " ")
    .replace(/[\r\n]+/g, " ");
export const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  // Numeric negatives are data, not spreadsheet formulas (RSSI must round-trip).
  if (typeof v !== "number" && /^[\s]*[=+@\-\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
const csv = (rows: unknown[][]) =>
  "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const slug = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 40) || "equipo";

export interface PortAssignment {
  link: Link;
  port: string;
  peer: Device;
}
function technicalPort(plan: Plan, sw: Device) {
  if (!sw.id.startsWith("core-")) return null;
  const used = plan.links.filter(
    (l) => (l.from === sw.id || l.to === sw.id) && l.medium === "cat6",
  ).length;
  const available =
    modelPortCount(modelFor(plan, sw.id)) ??
    plan.engineering?.coreCopperPorts ??
    24;
  return used < available
    ? modelFor(plan, sw.id)?.manufacturer.toLowerCase() === "mikrotik"
      ? `ether${used + 1}`
      : `GigabitEthernet1/0/${used + 1}`
    : null;
}
export function switchPorts(plan: Plan, sw: Device): PortAssignment[] {
  const mikrotik =
    modelFor(plan, sw.id)?.manufacturer.toLowerCase() === "mikrotik";
  let copper = 0,
    fiber = 0;
  return plan.links
    .filter((l) => l.from === sw.id || l.to === sw.id)
    .map((link) => ({
      link,
      peer: plan.devices.find(
        (d) => d.id === (link.from === sw.id ? link.to : link.from),
      )!,
      port:
        link.medium === "fiber"
          ? mikrotik
            ? `sfp-sfpplus${++fiber}`
            : `TenGigabitEthernet1/1/${++fiber}`
          : mikrotik
            ? `ether${++copper}`
            : `GigabitEthernet1/0/${++copper}`,
    }));
}

export function routerConfig(p: Plan): string {
  const gateway = p.devices.find((d) => d.type === "router"),
    model = gateway && modelFor(p, gateway.id);
  if (model && model.manufacturer.toLowerCase() !== "mikrotik")
    return `# ${md(model.manufacturer)} ${md(model.model)}: no hay adaptador de configuración para este modelo.\n# Consulta su documentación y usa el direccionamiento y VLAN del proyecto.\n`;
  const vlans = p.subnets
    .map((s) => s.vlan)
    .sort((a, b) => a - b)
    .join(",");
  const mgmt = p.subnets.find((s) => s.vlan === 10)!;
  const servers = p.devices.filter((d) => d.type === "server");
  const lines = [
    "# ReTech.IA - plantilla RouterOS 7 para equipo NUEVO / laboratorio.",
    "# Revisar nombres ether1 (WAN), ether2 (core), ether3 (core respaldo). No importar sobre una configuración existente.",
    "# Guardar backup y usar Safe Mode/consola. Cambiar usuario administrador y contraseña manualmente.",
    "# WAN por DHCP: adaptar si el operador requiere PPPoE, VLAN o IP fija. No incluye credenciales.",
    "# Este diseño es IPv4. IPv6 se desactiva para evitar una vía sin la política de firewall equivalente.",
    "# Requiere configuracion de red vacia, incluso en equipos nuevos con valores de fabrica. No restablece ni borra nada.",
    ':if ([:len [/interface ethernet find where name="ether1"]] = 0 || [:len [/interface ethernet find where name="ether2"]] = 0) do={ :error "ReTech: revisar interfaces ether1 y ether2 antes de importar" }',
    ...(p.brief.redundancy
      ? [
          ':if ([:len [/interface ethernet find where name="ether3"]] = 0) do={ :error "ReTech: falta ether3 para core de respaldo" }',
        ]
      : []),
    ':if ([:len [/interface bridge find]] > 0 || [:len [/interface vlan find]] > 0 || [:len [/ip address find]] > 0 || [:len [/ip dhcp-client find]] > 0 || [:len [/ip dhcp-server find]] > 0 || [:len [/ip pool find]] > 0 || [:len [/ip firewall filter find]] > 0 || [:len [/ip firewall nat find]] > 0) do={ :error "ReTech: se requiere configuracion de red vacia; preparar el equipo fuera de produccion con backup y consola" }',
    "/ipv6 settings set disable-ipv6=yes",
    "/interface bridge",
    "add name=br-lan protocol-mode=rstp vlan-filtering=no",
    "/interface bridge port",
    "add bridge=br-lan interface=ether2 ingress-filtering=yes frame-types=admit-only-vlan-tagged",
    ...(p.brief.redundancy
      ? [
          "add bridge=br-lan interface=ether3 ingress-filtering=yes frame-types=admit-only-vlan-tagged",
        ]
      : []),
    "/interface bridge vlan",
    `add bridge=br-lan tagged=br-lan,ether2${p.brief.redundancy ? ",ether3" : ""} vlan-ids=${vlans}`,
    "/interface vlan",
    ...p.subnets.map(
      (s) => `add name=vlan${s.vlan} interface=br-lan vlan-id=${s.vlan}`,
    ),
    "/ip address",
    ...p.subnets.map(
      (s) => `add address=${s.gateway}/${s.cidr} interface=vlan${s.vlan}`,
    ),
    "/ip dhcp-client",
    "add interface=ether1 add-default-route=yes use-peer-dns=no disabled=no",
    "/ip dns",
    "set allow-remote-requests=yes servers=1.1.1.1,9.9.9.9",
    "/ip pool",
    ...p.subnets
      .filter((s) => s.vlan >= 100)
      .map(
        (s) =>
          `add name=pool${s.vlan} ranges=${ipString(ipv4(s.networkAddress) + 2)}-${s.lastUsableIp}`,
      ),
    "/ip dhcp-server",
    ...p.subnets
      .filter((s) => s.vlan >= 100)
      .map(
        (s) =>
          `add name=dhcp${s.vlan} interface=vlan${s.vlan} address-pool=pool${s.vlan} lease-time=8h disabled=no`,
      ),
    "/ip dhcp-server network",
    ...p.subnets
      .filter((s) => s.vlan >= 100)
      .map(
        (s) =>
          `add address=${s.networkAddress}/${s.cidr} gateway=${s.gateway} dns-server=${s.gateway}`,
      ),
    "# Reservas: mantener las IP de los PC del inventario al configurar sus MAC reales.",
    "# Los nombres MAC no se inventan: consultar inventario-interfaces.csv y añadir leases estáticos.",
    "/ip firewall nat",
    "add chain=srcnat out-interface=ether1 action=masquerade",
    "/ip firewall filter",
    "add chain=input action=accept connection-state=established,related",
    "add chain=input action=drop connection-state=invalid",
    "add chain=input action=accept protocol=icmp",
    'add chain=input action=accept in-interface=ether1 protocol=udp src-port=67 dst-port=68 comment="WAN DHCP"',
    `add chain=input action=accept in-interface=vlan10 src-address=${mgmt.networkAddress}/${mgmt.cidr} comment="Administracion de gateway desde gestion"`,
    ...p.subnets
      .filter((s) => s.vlan >= 100)
      .flatMap((s) => [
        `add chain=input action=accept in-interface=vlan${s.vlan} protocol=udp dst-port=67,53 comment="DHCP y DNS"`,
        `add chain=input action=accept in-interface=vlan${s.vlan} protocol=tcp dst-port=53 comment="DNS TCP"`,
      ]),
    'add chain=input action=drop comment="Denegar resto hacia gateway"',
    "add chain=forward action=accept connection-state=established,related",
    "add chain=forward action=drop connection-state=invalid",
    `add chain=forward action=accept in-interface=vlan10 src-address=${mgmt.networkAddress}/${mgmt.cidr} comment="Gestion tecnica"`,
    ...p.subnets
      .filter((s) => s.vlan >= 100)
      .flatMap((s) => [
        ...(servers.length
          ? [
              `add chain=forward action=accept in-interface=vlan${s.vlan} dst-address=${servers[0].ip} protocol=tcp dst-port=445 comment="Archivos SMB3"`,
            ]
          : []),
        `add chain=forward action=accept in-interface=vlan${s.vlan} out-interface=ether1 comment="Salida Internet"`,
      ]),
    'add chain=forward action=drop comment="Aislamiento entre departamentos y gestion"',
    "/ip service",
    "set telnet disabled=yes",
    "set ftp disabled=yes",
    "set www disabled=yes",
    "set www-ssl disabled=yes",
    "set api disabled=yes",
    "set api-ssl disabled=yes",
    `set ssh address=${mgmt.networkAddress}/${mgmt.cidr}`,
    `set winbox address=${mgmt.networkAddress}/${mgmt.cidr}`,
    "/interface bridge set br-lan vlan-filtering=yes",
    "# Confirmar acceso desde un puerto temporal de gestion antes de retirar la consola.",
  ];
  return lines.join("\n") + "\n";
}

export function switchConfig(p: Plan, sw: Device): string {
  const model = modelFor(p, sw.id);
  if (model?.manufacturer.toLowerCase() === "mikrotik")
    return mikrotikSwitchConfig(p, sw);
  if (model && !/cisco/i.test(model.manufacturer))
    return `! ${md(model.manufacturer)} ${md(model.model)}: plantilla específica pendiente de un adaptador compatible.\n! Usa el inventario de puertos y VLAN para configurar el equipo según su fabricante.\n`;
  const mgmt = p.subnets.find((s) => s.vlan === 10)!;
  const vlans = p.subnets
    .map((s) => s.vlan)
    .sort((a, b) => a - b)
    .join(",");
  const isCore = sw.id.startsWith("core-");
  const lines = [
    "! ReTech.IA: plantilla Cisco IOS / IOS XE; revisar modelo y nombres de puertos.",
    "! Acceso: 24 puertos cobre + 2 SFP+. Core: tantos SFP+ como uplinks del inventario.",
    "! Crear cuenta local/AAA y claves SSH con credenciales propias antes de habilitar acceso remoto.",
    "configure terminal",
    `hostname ${slug(sw.id)}`,
    "no ip routing",
    "spanning-tree mode mst",
    "spanning-tree mst configuration",
    " name RETECH",
    " revision 1",
    ` instance 1 vlan ${vlans}`,
    " exit",
    ...(isCore
      ? [`spanning-tree mst 1 priority ${sw.id === "core-01" ? 4096 : 8192}`]
      : []),
    ...p.subnets.flatMap((s) => [
      `vlan ${s.vlan}`,
      ` name VLAN_${s.vlan}_${slug(s.department).slice(0, 22)}`,
      " exit",
    ]),
    `interface Vlan10`,
    ` ip address ${sw.ip} ${mask(mgmt.cidr)}`,
    " no shutdown",
    " exit",
    `ip default-gateway ${mgmt.gateway}`,
    ...switchPorts(p, sw).flatMap(({ peer, port, link }) => {
      const trunk = link.layer === "backbone" || peer.type === "ap";
      return [
        `interface ${port}`,
        ` description ${slug(peer.id)}`,
        trunk ? " switchport mode trunk" : " switchport mode access",
        ...(trunk
          ? [
              ` switchport trunk allowed vlan ${vlans}`,
              " switchport nonegotiate",
              ...(peer.type === "ap"
                ? [
                    " spanning-tree portfast trunk",
                    " spanning-tree bpduguard enable",
                  ]
                : []),
            ]
          : [
              ` switchport access vlan ${peer.vlan}`,
              " spanning-tree portfast",
              " spanning-tree bpduguard enable",
            ]),
        ...(peer.type === "ap" && p.brief.poe ? [" power inline auto"] : []),
        " no shutdown",
        " exit",
      ];
    }),
    ...(isCore
      ? [
          "! Puerto temporal para estacion tecnica: IP estatica indicada en INSTALACION.md.",
          `interface ${technicalPort(p, sw) || "REVISAR_PUERTO_LIBRE"}`,
          " description ESTACION_TECNICA_VLAN10",
          " switchport mode access",
          " switchport access vlan 10",
          " spanning-tree portfast",
          " spanning-tree bpduguard enable",
          " no shutdown",
          " exit",
        ]
      : []),
    "end",
    "! Revisar, probar y guardar manualmente: copy running-config startup-config",
  ];
  return lines.join("\n") + "\n";
}
function mikrotikSwitchConfig(p: Plan, sw: Device) {
  const ports = switchPorts(p, sw),
    mgmt = p.subnets.find((s) => s.vlan === 10)!;
  const technician = technicalPort(p, sw);
  const trunks = ports
    .filter(({ link, peer }) => link.layer === "backbone" || peer.type === "ap")
    .map((p) => p.port);
  const lines = [
    "# ReTech.IA · RouterOS 7 / MikroTik. Para configuración vacía; revisar en consola y guardar una copia previa.",
    ':if ([:len [/interface bridge find]] > 0 || [:len [/interface vlan find]] > 0 || [:len [/ip address find]] > 0) do={ :error "ReTech: requiere configuracion vacia" }',
    ...ports.map(
      ({ port }) =>
        `:if ([:len [/interface ethernet find where name="${port}"]] = 0) do={ :error "ReTech: falta ${port}" }`,
    ),
    `/system identity set name="${slug(sw.id)}"`,
    `/interface bridge add name=br-lan protocol-mode=rstp vlan-filtering=no priority=${sw.id === "core-01" ? "0x1000" : sw.id === "core-02" ? "0x2000" : "0x8000"}`,
    ...ports.map(
      ({ port, link, peer }) =>
        `/interface bridge port add bridge=br-lan interface=${port} ingress-filtering=yes frame-types=${link.layer === "backbone" || peer.type === "ap" ? "admit-only-vlan-tagged" : `admit-only-untagged-and-priority-tagged pvid=${peer.vlan ?? 10} edge=yes bpdu-guard=yes`}`,
    ),
    ...(technician
      ? [
          `/interface bridge port add bridge=br-lan interface=${technician} ingress-filtering=yes frame-types=admit-only-untagged-and-priority-tagged pvid=10 edge=yes bpdu-guard=yes`,
        ]
      : []),
    ...p.subnets.map((s) => {
      const untagged = ports
        .filter(
          ({ link, peer }) =>
            link.layer !== "backbone" &&
            peer.type !== "ap" &&
            peer.vlan === s.vlan,
        )
        .map((p) => p.port);
      if (s.vlan === 10 && technician) untagged.push(technician);
      return `/interface bridge vlan add bridge=br-lan vlan-ids=${s.vlan}${trunks.length || s.vlan === 10 ? ` tagged=${[...(s.vlan === 10 ? ["br-lan"] : []), ...trunks].join(",")}` : ""}${untagged.length ? ` untagged=${untagged.join(",")}` : ""}`;
    }),
    "/interface vlan add name=vlan10 interface=br-lan vlan-id=10",
    `/ip address add address=${sw.ip}/${mgmt.cidr} interface=vlan10`,
    `/ip route add dst-address=0.0.0.0/0 gateway=${mgmt.gateway}`,
    '/ip service set [find where name="telnet" || name="ftp" || name="www" || name="api" || name="api-ssl"] disabled=yes',
    `/ip service set [find where name="ssh"] address=${mgmt.networkAddress}/${mgmt.cidr}`,
    "/interface bridge set br-lan vlan-filtering=yes",
    "# Los AP reciben gestión VLAN10 etiquetada. Ajustar SSID/VLAN en su controlador.",
    "# No incluye credenciales. Mantener acceso de consola hasta validar gestión y VLAN.",
  ];
  return lines.join("\n") + "\n";
}
function mask(cidr: number) {
  return ipString(2 ** 32 - 2 ** (32 - cidr));
}

function installationGuide(p: Plan): string {
  const total = p.brief.departments.reduce((n, d) => n + d.hosts, 0);
  const ports = p.links.filter((l) => l.layer === "access").length;
  const mgmt = p.subnets.find((s) => s.vlan === 10)!;
  const restExample =
    '```powershell\n# Variables propias, sin contraseñas incrustadas; curl solicita la contraseña del usuario.\n$env:RETECH_CA_PEM = "C:\\certificados\\ca-cliente.pem"\n$env:RETECH_REST_USER = "usuario_solo_lectura"\ncurl.exe --cacert "$env:RETECH_CA_PEM" --user "$env:RETECH_REST_USER" "https://' +
    mgmt.gateway +
    '/rest/interface"\n```';
  return `# ${md(p.brief.name)} — Proyecto de instalación de red

Generado por ReTech.IA el ${p.createdAt}. Proyecto ${p.id}. Origen de distribución: ${p.source === "ai" ? "IA del proveedor configurado" : "diseño local paramétrico"}.

## 1. Requisitos y alcance

${md(p.brief.description)}

${p.brief.floors} plantas de ${p.brief.width} × ${p.brief.depth} m; ${total} ordenadores; ${p.brief.serverCount} servidores; ${p.brief.growthPercent}% de crecimiento; conexión WAN solicitada ${p.brief.internetMbps} Mbps. Wi-Fi: ${p.brief.wifi ? `${p.brief.accessPointsPerFloor} AP por planta (${p.brief.accessPointsPerFloor * p.brief.floors} en total)` : "no"}. PoE: ${p.brief.poe ? "sí" : "no"}. Doble core: ${p.brief.redundancy ? "sí" : "no"}.

Notas del cliente: ${md(p.brief.notes) || "Sin notas adicionales."}

${md(p.design.summary)}

${
  p.floorPlanReferences?.length
    ? `### Diseño guiado por planos

Este diseño 3D se ha generado con las siguientes referencias por planta:

| Planta | Archivo de origen | Página | Imagen de referencia (px) | Referencia |
| --- | --- | --- | --- | --- |
${p.floorPlanReferences.map((ref) => `| ${ref.floor + 1} | ${md(ref.name)} | ${ref.page ?? "—"} | ${ref.width} × ${ref.height} | ${md(ref.reference)} |`).join("\n")}

Los archivos originales y las imágenes rasterizadas no están incluidos en el proyecto ni en esta exportación; solo se conservan estos metadatos y el diseño 3D resultante. Para regenerar usando esos planos hay que volver a adjuntar los originales. El resultado es una interpretación conceptual rectangular, no un modelo CAD ni una medición certificada. Confirmar escala, dimensiones y muros in situ antes de instalar la red.
`
    : ""
}

### Supuestos y comprobaciones previas

${[...p.design.assumptions, ...p.warnings].map((w) => "- " + md(w)).join("\n")}

La IA propone espacios, no comandos de sistema. El direccionamiento, los dispositivos, los enlaces y las plantillas se calculan de forma determinista. El plano es conceptual, sin reconocimiento de muros reales ni certificación arquitectónica.

## 2. Inventario y montaje físico

${["router", "switch", "server", "computer", "ap", "rack"].map((t) => `- ${t}: ${p.devices.filter((d) => d.type === t).length}`).join("\n")}

- ${ports} enlaces de acceso actuales; switches de 24 puertos cobre más módulos SFP+ para los uplinks. La capacidad adicional queda reservada para crecimiento.
- Uplinks entre plantas/core: fibra, transceptores compatibles en ambos extremos, latiguillos y paneles ópticos. La clase de fibra, ópticas y velocidad se eligen tras medir distancias.
- Acceso a ordenadores y servidores: Cat6. AP: Cat6 y ${p.brief.poe ? "switch PoE con presupuesto eléctrico suficiente" : "fuente o inyector externo"}.
- Un rack por planta; añadir patch panels, organizadores, puesta a tierra y SAI dimensionado para el consumo real. Las U, potencia, ventilación y redundancia eléctrica requieren dimensionamiento posterior.
- Etiquetar ambos extremos según cableado.csv. Longitudes = recorrido ortogonal mostrado en el visor, subida/bajada a bandeja a 1,65 m y, entre plantas, paso por montante x=0,6/z=0,6, más 3 m de reserva y 15% adicional; no equivalen a una medición de obra. Altura física entre plantas: 3,6 m. La vista separada de plantas es una herramienta visual y no altera la longitud física calculada.
- Comprobar enlace permanente de cobre ≤90 m y canal ≤100 m. Si se supera, mover distribución o utilizar fibra.

## 3. Segmentación e IP

| Segmento | VLAN | Red | Gateway | Hosts de diseño |
| --- | --- | --- | --- | --- |
${p.subnets.map((s) => `| ${md(s.department)} | ${s.vlan} | ${s.networkAddress}/${s.cidr} | ${s.gateway} | ${s.hosts} |`).join("\n")}

La primera IP utilizable es el gateway. Las IP posteriores se asignan al inventario. Gestión usa VLAN10 y servidores VLAN20, con IP estática. Las VLAN de departamentos comienzan en 100 e incluyen crecimiento y capacidad para gateway. Los hosts de diseño no equivalen a equipos ya instalados.
${p.brief.serverCount === 0 ? "La VLAN20 queda reservada para una posible ampliación: no se instala ningún servidor ni se habilitan reglas SMB." : ""}

### Estación técnica de puesta en marcha

El core reserva GigabitEthernet1/0/2 como acceso sin etiquetas a VLAN10. Conectar el portátil del instalador a ese puerto con IP estática ${mgmt.lastUsableIp}/${mgmt.cidr}, máscara ${mask(mgmt.cidr)} y gateway ${mgmt.gateway}. Esa dirección queda fuera de los dispositivos inventariados y no hay DHCP en Gestión. No asignarla a otro equipo. La estación es una herramienta del instalador y no se cuenta como puesto solicitado. Si hay core secundario, usar el mismo portátil en uno solo de los puertos reservados cada vez.

## 4. Orden de configuración

1. Revisar planos reales, departamentos, salas, alcance y política de acceso con el cliente. Confirmar que las cotas corresponden a metros útiles.
2. Inventariar modelo, firmware, MAC, serie, potencia y puertos físicos de cada equipo. No se conocen estas MAC ni credenciales; completarlas antes de instalar.
3. Preparar gateway en laboratorio por consola. Revisar plantilla config/router-routeros7.rsc. WAN se supone DHCP en ether1 y LAN troncal etiquetada en ether2${p.brief.redundancy ? " y ether3" : ""}; adaptar según ISP.
4. Crear VLAN, direccionamiento, DHCP por departamento, resolución DNS y firewall. La VLAN10 se administra desde una estación técnica con IP estática de esa red; no usar las IP ya asignadas en inventario.
5. Configurar cada switch con su archivo config/switch-*.cfg. Verificar los puertos de puertos.csv: los nombres GigabitEthernet/TenGigabitEthernet son una convención que requiere adaptarse al modelo comprado.
6. Conectar troncales 802.1Q, después servidores, AP y puestos. Mantener puertos sin uso deshabilitados manualmente. Revisar port-security/802.1X según política.
7. ${p.brief.serverCount > 0 ? `Configurar los ${p.brief.serverCount} servidores con las IP del inventario, su máscara, gateway VLAN20 y DNS externo/aprobado. El primero propone archivos SMB3 y el segundo, si existe, monitorización. Los servidores adicionales quedan disponibles para los roles que defina el cliente. Revisar permisos, copias y exposición de cada servicio. Los servicios/aplicaciones concretos no se instalan automáticamente.` : "No se han solicitado servidores. Mantener VLAN20 reservada; no instalar servicios de archivos ni monitorización local."}
8. Para cada PC: activar DHCP y añadir reserva por MAC con la IP propuesta en inventario-interfaces.csv. Sin reserva, DHCP puede ofrecer otra IP del mismo segmento; el plano muestra la dirección prevista, no una lectura en vivo.
9. Aplicar la política Wi-Fi descrita abajo, probar cobertura y completar checklist de aceptación.

## 5. Protocolos y servicios

| Servicio | Protocolo / puerto | Política propuesta |
| --- | --- | --- |
| VLAN | IEEE 802.1Q | Troncales etiquetadas; acceso sin etiquetas por VLAN |
| Prevención de bucles | MSTP/RSTP IEEE 802.1s/802.1w | Instancia MST1 en switches, región RETECH; interoperabilidad con RSTP del gateway |
| DHCP | UDP67/68 | Un ámbito por departamento; gateway y DNS del segmento |
| DNS | UDP53 y TCP53 | Resolver del gateway para departamentos; upstream 1.1.1.1/9.9.9.9, sustituibles por DNS corporativo |
| Archivos | SMB3 / TCP445 | ${p.brief.serverCount > 0 ? "Departamentos → servidor de archivos; sin apertura general entre VLAN" : "No solicitado; no se crea una regla de acceso SMB"} |
| Gestión | SSH / TCP22; Winbox / TCP8291 | Solo desde red ${mgmt.networkAddress}/${mgmt.cidr}; sin publicación WAN |
| Monitorización futura | SNMPv3 UDP161/162; syslog TCP6514; NTP UDP123 | Configurar usuarios/certificados y reglas específicas tras elegir herramientas; no habilitados por estas plantillas |
| Wi-Fi | WPA3/WPA2 Enterprise y 802.1X si existe RADIUS | Ver sección Wi-Fi; no se genera una contraseña común |

El firewall del gateway acepta respuestas establecidas, bloquea tráfico inválido, permite Internet a departamentos${p.brief.serverCount > 0 ? " y SMB al primer servidor" : ""}, y deniega el resto entre VLAN. La estación de gestión sí puede administrar las VLAN. El ICMP al gateway está permitido para diagnóstico. No hay reglas de publicación de servicios hacia Internet. La red de servidores necesita reglas de actualización saliente si el cliente las autoriza; no se habilitan implícitamente.

## 6. Wi-Fi

${p.brief.wifi ? `Se instalan ${p.brief.accessPointsPerFloor} AP por planta (${p.brief.accessPointsPerFloor * p.brief.floors} en total), según el requisito del cliente. Su distribución es conceptual, no un estudio RF. Conectar cada AP a un puerto troncal, gestión etiquetada VLAN10 y SSID por segmento autorizado. El AP debe soportar VLAN de gestión etiquetada y múltiples SSID; algunos modelos gestionan el AP en una VLAN nativa sin etiquetas y necesitarán adaptar ambos extremos. Las plantillas actuales mantienen la VLAN10 etiquetada, sin cambiar la VLAN nativa. Desactivar DTP en el switch y no habilitar funciones mesh/bridge que formen un bucle sobre el puerto con PortFast/BPDU Guard. Usar WPA3 Enterprise con RADIUS si está disponible; en instalaciones pequeñas, WPA3 Personal con claves únicas gestionadas por el cliente. Configurar país, canales, potencia, aislamiento y acceso por VLAN tras medir cobertura e interferencias. El presupuesto DHCP contempla solo los hosts y crecimiento declarados: si hay dispositivos Wi-Fi adicionales, añadirlos a los requisitos y regenerar.` : "Wi-Fi no solicitado: no se instalan AP ni se configuran SSID."}

## 7. Redundancia y capacidad

${p.brief.redundancy ? "El core secundario tiene otra troncal al gateway y cada switch de acceso tiene un segundo uplink. MSTP/RSTP bloquea caminos alternativos para evitar bucles; validar interoperabilidad del hardware y ejecutar prueba de desconexión. Gateway, WAN, alimentación y servidores continúan siendo puntos únicos de fallo. No incluye VRRP, LACP ni replicación de servicios." : "Una troncal al core y un uplink por switch de acceso. No hay tolerancia a fallo del core/gateway. Si se necesita continuidad, activar doble core y diseñar también WAN, energía y servicios redundantes."}

La velocidad WAN declarada es un requisito, no una garantía. Revisar throughput del gateway con firewall, velocidad de backplane, uplinks y presupuesto PoE contra los modelos seleccionados.

## 8. APIs y métodos

La IA se consume desde el proceso de escritorio, utilizando la API del proveedor elegido y la clave del usuario. El plano exportado no contiene claves. La llamada genera datos estructurados de distribución; las respuestas se validan antes de crear equipos o configuraciones.

### APIs de IA utilizadas por el escritorio

| Proveedor | Método y endpoint | Autenticación | Cuerpo principal |
| --- | --- | --- | --- |
| OpenAI | POST https://api.openai.com/v1/chat/completions | Authorization: Bearer CLAVE_DEL_USUARIO | model, messages; formato de respuesta JSON |
| Anthropic | POST https://api.anthropic.com/v1/messages | x-api-key: CLAVE_DEL_USUARIO; anthropic-version: 2023-06-01 | model, system, messages, max_tokens |
| Gemini | POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent | x-goog-api-key: CLAVE_DEL_USUARIO | systemInstruction, contents, generationConfig |
| Compatible con OpenAI | POST {baseUrl}/chat/completions | Bearer si el servidor exige clave | model, messages; respuesta choices[0].message.content |

Todas las llamadas envían Content-Type: application/json. En Compatible, baseUrl incluye el prefijo del servidor (habitualmente /v1), sin añadir otra vez ese prefijo. El modelo debe admitir texto y seguir el esquema de salas; compatibilidad con Chat Completions no implica compatibilidad con cualquier modelo. El botón Probar conexión realiza una inferencia breve y puede consumir cuota. El endpoint local solo permite HTTP en loopback; los proveedores remotos usan HTTPS.

Referencias: [Chat Completions](https://developers.openai.com/api/reference/resources/chat), [Anthropic Messages](https://platform.claude.com/docs/en/api/overview), [Gemini generateContent](https://ai.google.dev/api/generate-content).

### API REST opcional de RouterOS

Las plantillas deshabilitan www, www-ssl, api y api-ssl. La REST de RouterOS funciona mediante www-ssl, no mediante el servicio binario api. Por tanto, mantener api deshabilitado no sustituye al cierre de www-ssl.

Si el cliente necesita automatización, activar REST solo en HTTPS con certificado de servidor cuyo SAN coincida con ${mgmt.gateway} (o con el nombre DNS que se utilice), firmado por la CA del cliente. Asignarlo a www-ssl, restringir el servicio y firewall a VLAN10, y crear un usuario por integración. Para lectura, un grupo con políticas read,api,rest-api es suficiente según el manual actual; no conceder write ni sensitive. Registrar vencimiento y renovación del certificado. No activar www en HTTP ni publicar el servicio en WAN. La propiedad de restricción de servicio se denomina available-from en RouterOS 7.26 y address en versiones anteriores: comprobar la sintaxis del firmware instalado.

| Método REST | Endpoint de ejemplo | Operación |
| --- | --- | --- |
| GET | /rest/interface; /rest/ip/address | Consultar interfaces o direcciones |
| PUT | /rest/ip/address | Crear un registro con JSON; requiere permisos de escritura |
| PATCH | /rest/ip/address/{id} | Modificar el registro identificado por .id |
| DELETE | /rest/ip/address/{id} | Eliminar un registro permitido; no elimina interfaces físicas |
| POST | /rest/interface/print | Ejecutar el comando print; otros comandos dependen del menú y permisos |

La API utiliza HTTP Basic sobre TLS. Ejemplo de consulta de solo lectura desde la estación técnica, después de configurar certificado y usuario propios; no omitir la validación de CA:

${restExample}

Las operaciones que envían parámetros usan JSON y Content-Type: application/json. El escritorio no ejecuta ninguna de estas acciones sobre el hardware; se documentan para una integración posterior. [Manual oficial de REST RouterOS](https://manual.mikrotik.com/docs/developer-guides/rest-api/), [métodos REST en RouterOS 7](https://help.mikrotik.com/docs/spaces/ROS/pages/47579162/REST%2BAPI).

El backend Java existente expone estas operaciones para integración independiente:

| Método | Ruta | Uso |
| --- | --- | --- |
| POST | /api/network/subnets | Cálculo IPv4 básico con baseNetwork y departments |
| POST | /api/planning/building-proposal | Estimación básica con buildingName, floors, baseNetwork y departments |

El escritorio usa su motor local ampliado: agrega VLAN de gestión/servidores, gateway y crecimiento; sus resultados pueden diferir de los endpoints del MVP Java. No requiere que ese servidor esté encendido. Los endpoints Java no administran equipos reales.

Para automatización de la infraestructura, habilitar REST/NETCONF/SSH únicamente en equipos compatibles, con TLS, cuentas de mínimo privilegio y acceso desde Gestión. Estas plantillas mantienen las APIs del router deshabilitadas. No se inventan URLs, credenciales o métodos de fabricantes no seleccionados; revisar la documentación del modelo antes de activar administración programática.

## 9. Checklist de puesta en servicio

- [ ] Validar alcance, distribución y cableado con planos y visita presencial.
- [ ] Completar MAC, serie, modelo, etiquetas, interfaces y credenciales propias.
- [ ] Guardar backup previo y probar recuperación por consola.
- [ ] Certificar cobre/fibra y registrar resultados por cable.
- [ ] Confirmar VLAN permitidas, gateway y máscara de cada equipo.
- [ ] Probar DHCP, reserva por MAC, DNS UDP/TCP y renovación de concesión.
- [ ] Probar Internet y rendimiento con varios puestos simultáneos.
- [ ] Probar acceso a archivos y denegación entre departamentos/gestión.
- [ ] Probar gestión solo desde estación técnica y bloqueo desde WAN.
- [ ] Verificar PoE, temperatura, SAI y cobertura Wi-Fi.
- [ ] Si hay doble core, retirar uplinks por turno y medir recuperación sin bucles.
- [ ] Actualizar firmware, sustituir claves temporales y guardar configuración final.
- [ ] Documentar copias, restauración, contactos y calendario de mantenimiento.

## 10. Archivos entregados

- proyecto.retech: proyecto portátil con los planos raster incluidos, si se exporta desde el escritorio.
- proyecto.retech.json: proyecto editable sin bytes de los planos ni credenciales.
${p.floorPlanReferences?.length ? "- planos-referencia.json: metadatos de los planos usados, sin imágenes ni archivos originales.\n" : ""}
- inventario.csv e inventario-interfaces.csv: equipos, direcciones y datos que completar.
- subredes.csv: direccionamiento y gateways.
- cableado.csv y puertos.csv: conexiones, medios, longitudes estimadas e interfaces de referencia.
- rutas-cableado.json: puntos de cada recorrido en metros (X,Y,Z), coherentes con las alturas guardadas de cada planta.
- config/router-routeros7.rsc: plantilla gateway, DHCP, DNS, NAT y firewall.
- config/switch-*.cfg: configuración individual de VLAN, gestión y puertos.
- config/puestos-y-servidores.md: configuración por puesto, reservas DHCP pendientes de MAC, servidores y AP.

Referencias técnicas: [MikroTik Bridge VLAN Table](https://help.mikrotik.com/docs/spaces/ROS/pages/28606465/Bridge%2BVLAN%2BTable), [MikroTik VLAN](https://help.mikrotik.com/docs/spaces/ROS/pages/88014957/VLAN), [Cisco MST/RSTP](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-0_1_se/command/reference/cr_2960/cli3.pdf).
`;
}

export function buildExportFiles(input: Plan): ExportFile[] {
  const p = validatePlan(input);
  const switches = p.devices.filter((d) => d.type === "switch");
  return [
    { path: "INSTALACION.md", content: installationGuide(p) },
    ...(p.brief.wifi || p.measurements?.length
      ? [
          {
            path: "analisis-wifi.json",
            content: JSON.stringify(
              {
                radios: p.radios,
                model:
                  "Modelo preliminar log-distance con materiales, aberturas y perfiles de radio; no certificación RF",
                settings: rfSettingsFor(p),
                comparison: measurementComparison(p),
                floors: Array.from({ length: p.brief.floors }, (_, floor) => ({
                  floor,
                  ...predictCoverage(p, floor),
                })),
              },
              null,
              2,
            ),
          },
          {
            path: "mediciones-wifi.csv",
            content: csv([
              [
                "id",
                "x",
                "z",
                "floor",
                "rssi",
                "apId",
                "band",
                "apX",
                "apZ",
                "apFloor",
                "source",
                "measuredAt",
              ],
              ...(p.measurements ?? []).map((r) => [
                r.id,
                r.x,
                r.z,
                r.floor + 1,
                r.rssiDbm,
                r.apId,
                r.band,
                r.apX,
                r.apZ,
                r.apFloor + 1,
                r.source,
                r.measuredAt ?? "",
              ]),
            ]),
          },
        ]
      : []),
    { path: "proyecto.retech.json", content: JSON.stringify(p, null, 2) },
    {
      path: "catalogo-modelos.json",
      content: JSON.stringify(
        { models: modelsFor(p), selection: p.hardware || null },
        null,
        2,
      ),
    },
    {
      path: "red-observada.json",
      content: JSON.stringify(
        p.observedNetwork || { scans: [], hosts: [] },
        null,
        2,
      ),
    },
    { path: "informe-cliente.html", content: buildReportHtml(p) },
    {
      path: "revision-tecnica.json",
      content: JSON.stringify(auditPlan(p), null, 2),
    },
    {
      path: "presupuesto.json",
      content: JSON.stringify(estimateCost(p), null, 2),
    },
    {
      path: "materiales-presupuesto.csv",
      content: csv([
        [
          "Partida",
          "Cantidad",
          "Unidad",
          "Precio_unitario",
          "Importe",
          "Moneda",
          "Base_calculo",
        ],
        ...estimateCost(p).lines.map((line) => [
          line.name,
          line.quantity,
          line.unit,
          line.unitPrice ?? "SIN COTIZAR",
          line.subtotal ?? "SIN COTIZAR",
          estimateCost(p).settings.currency,
          line.basis,
        ]),
      ]),
    },
    ...(p.floorPlanReferences?.length
      ? [
          {
            path: "planos-referencia.json",
            content: JSON.stringify(p.floorPlanReferences, null, 2),
          },
        ]
      : []),
    {
      path: "inventario.csv",
      content: csv([
        [
          "ID",
          "Equipo",
          "Tipo",
          "Planta",
          "Sala",
          "X_m",
          "Z_m",
          "IP",
          "VLAN",
          "Puertos_cobre",
          "Fabricante",
          "Modelo",
          "IP_observada",
          "MAC_observada",
          "Fecha_observacion",
        ],
        ...p.devices.map((d) => [
          d.id,
          d.label,
          d.type,
          d.floor + 1,
          d.roomId,
          d.x,
          d.z,
          d.ip,
          d.vlan,
          modelPortCount(modelFor(p, d.id)) ?? d.ports,
          modelFor(p, d.id)?.manufacturer,
          modelFor(p, d.id)?.model,
          p.observedNetwork?.hosts.find((h) => h.deviceId === d.id)?.ip,
          p.observedNetwork?.hosts.find((h) => h.deviceId === d.id)?.mac,
          p.observedNetwork?.hosts.find((h) => h.deviceId === d.id)?.observedAt,
        ]),
      ]),
    },
    {
      path: "inventario-interfaces.csv",
      content: csv([
        [
          "ID",
          "IP_prevista",
          "Mascara",
          "Gateway",
          "VLAN",
          "Metodo",
          "MAC_real_o_pendiente",
          "Modelo_asignado_o_pendiente",
          "Serie_completar",
        ],
        ...p.devices
          .filter((d) => d.ip)
          .map((d) => {
            const s = p.subnets.find((s) => s.vlan === d.vlan)!;
            return [
              d.id,
              d.ip,
              mask(s.cidr),
              s.gateway,
              d.vlan,
              d.type === "computer" ? "DHCP con reserva por MAC" : "Estatica",
              p.observedNetwork?.hosts.find((h) => h.deviceId === d.id)?.mac ||
                "",
              modelFor(p, d.id)
                ? `${modelFor(p, d.id)!.manufacturer} ${modelFor(p, d.id)!.model}`
                : "",
              "",
            ];
          }),
      ]),
    },
    {
      path: "subredes.csv",
      content: csv([
        [
          "Departamento",
          "VLAN",
          "Red",
          "CIDR",
          "Gateway",
          "Primer_host",
          "Ultimo_host",
          "Broadcast",
          "Capacidad",
          "Hosts_diseno",
        ],
        ...p.subnets.map((s) => [
          s.department,
          s.vlan,
          s.networkAddress,
          s.cidr,
          s.gateway,
          s.firstUsableIp,
          s.lastUsableIp,
          s.broadcastAddress,
          s.usableHosts,
          s.hosts,
        ]),
      ]),
    },
    {
      path: "cableado.csv",
      content: csv([
        ["Cable", "Origen", "Destino", "Medio", "Capa", "Longitud_estimada_m"],
        ...p.links.map((l) => [
          l.id,
          l.from,
          l.to,
          l.medium,
          l.layer,
          l.length,
        ]),
      ]),
    },
    {
      path: "rutas-cableado.json",
      content: JSON.stringify(
        {
          units: "m",
          floors: Array.from({ length: p.brief.floors }, (_, floor) => ({
            floor,
            height: floorHeight(p, floor),
            elevation: floorElevation(p, floor),
          })),
          walls: resolveWalls(p),
          links: p.links.map((link) => ({
            ...link,
            points: resolveLinkPath(p, link),
          })),
        },
        null,
        2,
      ),
    },
    {
      path: "puertos.csv",
      content: csv([
        [
          "Switch",
          "Puerto_referencia",
          "Cable",
          "Destino",
          "Modo",
          "VLAN_acceso_o_permitidas",
        ],
        ...switches.flatMap((sw) =>
          switchPorts(p, sw).map(({ port, link, peer }) => [
            sw.id,
            port,
            link.id,
            peer.id,
            link.layer === "backbone" || peer.type === "ap"
              ? "trunk"
              : "access",
            link.layer === "backbone" || peer.type === "ap"
              ? p.subnets.map((s) => s.vlan).join(";")
              : peer.vlan,
          ]),
        ),
        ...switches
          .filter((sw) => technicalPort(p, sw))
          .map((sw) => [
            sw.id,
            technicalPort(p, sw),
            "RESERVADO",
            "Estacion tecnica del instalador",
            "access",
            10,
          ]),
      ]),
    },
    { path: "config/router-routeros7.rsc", content: routerConfig(p) },
    { path: "config/puestos-y-servidores.md", content: hostGuide(p) },
    ...switches.map((sw) => ({
      path: `config/switch-${sw.id}.cfg`,
      content: switchConfig(p, sw),
    })),
  ];
}

function hostGuide(p: Plan): string {
  const powershellCode =
    '```powershell\nGet-NetAdapter\nSet-NetIPInterface -InterfaceAlias "INTERFAZ_REAL" -AddressFamily IPv4 -Dhcp Enabled\nSet-DnsClientServerAddress -InterfaceAlias "INTERFAZ_REAL" -ResetServerAddresses\n```\n';
  return `# Configuración de puestos, servidores y AP

La dirección MAC y el nombre de interfaz dependen del hardware real. Sustituir los marcadores antes de ejecutar comandos. No copiar comandos de este documento sin revisar la interfaz; pueden interrumpir la conexión de administración. No se incluyen contraseñas ni se inventan claves de red.

## Puestos Windows

Cada PC se conecta al puerto de acceso indicado en puertos.csv. La VLAN la impone el switch: el adaptador del PC no etiqueta tramas. Activar IPv4 y DNS automáticos en Configuración → Red → Adaptador → IPv4. También se puede usar PowerShell como administrador, sustituyendo INTERFAZ_REAL por el nombre obtenido con Get-NetAdapter:

${powershellCode}
La reserva DHCP vincula cada equipo a la IP prevista. Desde la consola del router, reemplazar MAC_REAL por su dirección MAC. Estas son las reservas que hay que completar:

| Equipo | IP | VLAN | Servidor DHCP | Comando RouterOS con MAC pendiente |
| --- | --- | --- | --- | --- |
${p.devices
  .filter((d) => d.type === "computer")
  .map(
    (d) =>
      `| ${md(d.label)} | ${d.ip} | ${d.vlan} | dhcp${d.vlan} | /ip dhcp-server lease add server=dhcp${d.vlan} address=${d.ip} mac-address=MAC_REAL comment=${d.id} |`,
  )
  .join("\n")}

Sin estas reservas, el ámbito DHCP funcionará, pero las direcciones asignadas pueden diferir de las previstas en el plano. Confirmar que no existen leases previos en conflicto y renovar la concesión tras registrar cada MAC.

## Servidores

${p.brief.serverCount === 0 ? "No se han solicitado servidores. La VLAN20 queda reservada sin equipos instalados." : ""}
${p.devices
  .filter((d) => d.type === "server")
  .map((d) => {
    const s = p.subnets.find((s) => s.vlan === d.vlan)!;
    return `### ${md(d.label)} (${d.id})

- IPv4 estática: ${d.ip}/${s.cidr}.
- Máscara: ${mask(s.cidr)}.
- Gateway: ${s.gateway}.
- Puerto del switch: acceso VLAN${s.vlan}, sin etiquetado en el servidor.
- DNS: resolvedor corporativo autorizado. Los DNS externos necesitan autorización de salida desde VLAN20; la plantilla no abre tráfico saliente general de servidores.
- Desactivar servicios no utilizados, actualizar sistema, crear cuentas separadas y configurar firewall local.
- ${d.id === "server-1" ? "Instalar servicio SMB3, crear recursos y permisos por grupos; deshabilitar SMB1 y acceso anónimo. Permitir TCP445 únicamente desde las subredes autorizadas. Configurar copias externas y probar restauración." : d.id === "server-2" ? "Elegir plataforma de monitorización, alta de dispositivos por IP, cuentas SNMPv3 y alertas. Añadir reglas específicas de acceso desde VLAN20 antes de activar sondeos; no abrir toda la red por defecto." : "Rol de aplicación pendiente de concretar con el cliente: no se inventa un servicio. Documentar sistema, puertos y destinos necesarios y crear reglas específicas antes de instalarlo."}
`;
  })
  .join("\n")}

## AP

${
  p.brief.wifi
    ? p.devices
        .filter((d) => d.type === "ap")
        .map((d) => {
          const s = p.subnets.find((s) => s.vlan === 10)!;
          return `- ${d.id}: IP estática ${d.ip}/${s.cidr}, gateway ${s.gateway}, gestión VLAN10 etiquetada. Puerto troncal según puertos.csv. Asociar SSID a VLAN de departamentos autorizados; no usar VLAN10 como red de usuarios. Configurar país, canales, seguridad WPA3 y claves/RADIUS del cliente. Alimentación: ${p.brief.poe ? "PoE; comprobar presupuesto y estándar del equipo" : "fuente local o inyector"}.`;
        })
        .join("\n")
    : "No se han solicitado puntos de acceso."
}

Los AP y servidores pueden requerir DNS/NTP/HTTPS hacia servicios del fabricante. Evaluar esas dependencias y autorizar destinos/puertos concretos tras seleccionar el modelo y los servicios. Ningún dispositivo recibe credenciales de IA.
`;
}

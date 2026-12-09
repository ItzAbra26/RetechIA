import type { Brief } from "./types";
export const sampleBrief: Brief = {
  name: "Campus Norte",
  kind: "office",
  description:
    "Oficinas de dos plantas con una recepción luminosa, zona de trabajo abierta y una sala de reuniones por planta. Sala de servidores en la planta baja y armario técnico en la planta superior. Separar Administración, Desarrollo y Dirección con VLAN. Conectar todas las mesas por cable y disponer de Wi-Fi en ambas plantas.",
  floors: 2,
  width: 32,
  depth: 22,
  baseNetwork: "192.168.10.0/24",
  growthPercent: 25,
  wifi: true,
  poe: true,
  redundancy: false,
  internetMbps: 1000,
  serverCount: 2,
  accessPointsPerFloor: 1,
  departments: [
    { name: "Administración", hosts: 28, floor: 0 },
    { name: "Desarrollo", hosts: 18, floor: 1 },
    { name: "Dirección", hosts: 12, floor: 1 },
  ],
  notes:
    "Servidores locales para archivos y monitorización. Acceso de gestión restringido al equipo técnico.",
};

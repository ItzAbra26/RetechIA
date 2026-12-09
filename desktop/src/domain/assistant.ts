import type { Plan } from "./types";
import type { ConnectionProfile } from "./operations";
import { validatePlan } from "./schema";
import { auditPlan, estimateCost, profileFor } from "./engineering";
import { measurementComparison, rfSettingsFor } from "./rf";
import { routerConfig, switchConfig } from "./export";
import { modelsFor } from "./catalogue";

export interface AssistantAction {
  id: string;
  title: string;
  kind: "inspect" | "diagnose" | "command";
  connectionId: string | null;
  command: string | null;
  risk: "read" | "change";
  explanation: string;
}
export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  actions?: AssistantAction[];
}
export interface AssistantBridge {
  load(projectId: string): Promise<AssistantMessage[]>;
  save(projectId: string, messages: AssistantMessage[]): Promise<void>;
  ask(input: {
    projectId: string;
    question: string;
    context: string;
    history: AssistantMessage[];
  }): Promise<AssistantMessage>;
  status(projectId: string): Promise<{ pending: boolean }>;
  cancel(projectId: string): Promise<void>;
  observations(projectId: string): Promise<
    {
      connectionId: string;
      label: string;
      finishedAt: string;
      exitCode: number | null;
      output: string;
      truncated: boolean;
    }[]
  >;
}
export function assistantContext(
  input: Plan,
  connections: ConnectionProfile[],
  observations: unknown[],
) {
  const plan = validatePlan(input),
    cost = estimateCost(plan);
  const context = {
    source:
      "Proyecto de planificación ReTech.IA; no representa una red descubierta automáticamente",
    project: {
      id: plan.id,
      brief: plan.brief,
      floorPlanReferences: plan.floorPlanReferences,
      design: {
        ...plan.design,
        drawings: plan.design.drawings?.map((d) => ({
          id: d.id,
          name: d.name,
          floor: d.floor,
          format: d.format,
          sourceUnits: d.sourceUnits,
          scaleToMetres: d.scaleToMetres,
          entities: d.entities.length,
          layers: [...new Set(d.entities.map((e) => e.layer))],
          omitted: d.omitted,
        })),
      },
    },
    plannedNetwork: {
      subnets: plan.subnets,
      devices: plan.devices,
      links: plan.links,
    },
    engineering: { profile: profileFor(plan), findings: auditPlan(plan) },
    hardware: {
      selection: plan.hardware,
      models: modelsFor(plan)
        .filter((m) =>
          plan.hardware?.assignments.some((a) => a.modelId === m.id),
        )
        .slice(0, 40)
        .map((m) => ({ ...m, notes: m.notes.slice(0, 500) })),
    },
    observedNetwork: plan.observedNetwork
      ? {
          scans: plan.observedNetwork.scans.slice(0, 10),
          totalHosts: plan.observedNetwork.hosts.length,
          hosts: plan.observedNetwork.hosts.slice(0, 200).map((h, i) => ({
            ...h,
            snmp: h.snmp
              ? {
                  ...h.snmp,
                  interfaces: h.snmp.interfaces.slice(0, i < 5 ? 64 : 0),
                  vlans: h.snmp.vlans.slice(0, i < 5 ? 32 : 0),
                  neighbors: h.snmp.neighbors.slice(0, i < 5 ? 32 : 0),
                  totalInterfaces: h.snmp.interfaces.length,
                  totalVlans: h.snmp.vlans.length,
                  totalNeighbors: h.snmp.neighbors.length,
                }
              : undefined,
          })),
        }
      : undefined,
    budget: { ...cost, lines: cost.lines.map(({ basis, ...line }) => line) },
    wifi: {
      radios: plan.radios,
      settings: rfSettingsFor(plan),
      comparison: measurementComparison(plan),
      note: "Predicción simplificada; sin capacidad ni velocidad garantizadas",
    },
    installationTemplates: {
      source:
        "Plantillas generadas; no son configuraciones leídas de equipos reales",
      routerOS: routerConfig(plan).slice(0, 16000),
      switches: plan.devices
        .filter((device) => device.type === "switch")
        .slice(0, 12)
        .map((device) => ({
          deviceId: device.id,
          config: switchConfig(plan, device).slice(0, 6000),
        })),
    },
    userConnections: connections.map(
      ({ id, label, host, port, username, platform, deviceId }) => ({
        id,
        label,
        host,
        port,
        username,
        platform,
        deviceId,
        source: "Conexión introducida por el usuario",
      }),
    ),
    observations,
    contextLimits:
      "Los dibujos de referencia se resumen; se incluyen hasta 200 observaciones de equipo, detalle SNMP ampliado de cinco y hasta doce plantillas de switch recortadas. Las fuentes y sus fechas se conservan.",
  };
  let encoded = JSON.stringify(context);
  if (new TextEncoder().encode(encoded).byteLength > 480000) {
    context.installationTemplates.switches = [];
    context.installationTemplates.routerOS =
      "Plantilla omitida del contexto por tamaño; disponible en Documentación.";
    context.observations = [];
    context.contextLimits +=
      " Se han omitido las plantillas y registros para ajustar el tamaño.";
    encoded = JSON.stringify(context);
  }
  if (new TextEncoder().encode(encoded).byteLength > 480000)
    throw new Error(
      "El contexto de este proyecto supera el límite del asistente. Reduce observaciones o fichas extensas antes de consultar.",
    );
  return encoded;
}

import type { RemoteBridge } from "./operations";
import type { AssistantBridge } from "./assistant";
import type { NetworkBridge, NetworkInventory } from "./network";
export type BuildingKind =
  "office" | "house" | "hospital" | "education" | "industrial";
export interface Department {
  name: string;
  hosts: number;
  floor: number;
}
export interface Brief {
  name: string;
  kind: BuildingKind;
  description: string;
  floors: number;
  width: number;
  depth: number;
  baseNetwork: string;
  growthPercent: number;
  wifi: boolean;
  poe: boolean;
  redundancy: boolean;
  internetMbps: number;
  serverCount: number;
  accessPointsPerFloor: number;
  departments: Department[];
  notes: string;
}
export type RoomType =
  "office" | "server" | "meeting" | "reception" | "utility";
export interface Room {
  id: string;
  name: string;
  type: RoomType;
  floor: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  department?: string;
  boundary?: PolygonBoundary;
}
export type PointXZ = [number, number];
export interface PolygonBoundary {
  outer: PointXZ[];
  holes?: PointXZ[][];
}
export interface BuildingDesign {
  rooms: Room[];
  summary: string;
  assumptions: string[];
  floors?: FloorGeometry[];
  walls?: WallDefinition[];
  drawings?: ImportedDrawing[];
}
export interface DrawingEntity {
  id: string;
  label: string;
  layer: string;
  kind: "line" | "space" | "wall" | "slab" | "door" | "window";
  points: PointXZ[];
  holes?: PointXZ[][];
  closed: boolean;
  elevation: number;
  height?: number;
}
export interface ImportedDrawing {
  id: string;
  name: string;
  format: "DXF" | "IFC";
  floor: number;
  sourceUnits: string;
  scaleToMetres: number;
  sourceOrigin: PointXZ;
  importedAt: string;
  entities: DrawingEntity[];
  omitted: Record<string, number>;
}
export type WallMaterial =
  "drywall" | "brick" | "concrete" | "glass" | "wood" | "metal";
export interface FloorGeometry {
  floor: number;
  height: number;
  boundary?: PolygonBoundary;
}
export interface WallOpening {
  id: string;
  type: "door" | "window";
  offset: number;
  width: number;
  bottom: number;
  height: number;
  open: boolean;
}
export interface WallDefinition {
  id: string;
  edgeId?: string;
  floor: number;
  start?: PointXZ;
  end?: PointXZ;
  material: WallMaterial;
  thickness: number;
  height: number;
  enabled: boolean;
  openings: WallOpening[];
}
export interface Subnet {
  department: string;
  networkAddress: string;
  cidr: number;
  usableHosts: number;
  firstUsableIp: string;
  lastUsableIp: string;
  broadcastAddress: string;
  gateway: string;
  vlan: number;
  hosts: number;
  floor: number;
}
export type DeviceType =
  | "router"
  | "firewall"
  | "switch"
  | "server"
  | "computer"
  | "ap"
  | "rack"
  | "printer";
export interface Device {
  id: string;
  label: string;
  type: DeviceType;
  floor: number;
  x: number;
  z: number;
  roomId: string;
  ip?: string;
  vlan?: number;
  ports?: number;
}
export interface Link {
  id: string;
  from: string;
  to: string;
  medium: "cat6" | "fiber";
  layer: "access" | "backbone";
  length: number;
}
export interface FloorPlanReference {
  id: string;
  name: string;
  floor: number;
  width: number;
  height: number;
  page?: number;
  reference: string;
  assetId?: string;
  transform?: ReferenceTransform;
}
export interface ReferenceTransform {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotation: number;
  calibration?: { pixelA: PointXZ; pixelB: PointXZ; distanceM: number };
}
export interface FloorPlanAttachment extends FloorPlanReference {
  mimeType: "image/png" | "image/jpeg";
  data: string;
}
export interface DevicePlacement {
  deviceId: string;
  roomId: string;
  x: number;
  z: number;
}
export interface CableRouteEdit {
  linkId: string;
  via: [number, number, number][];
}
export interface ProjectEdits {
  devicePlacements: DevicePlacement[];
  cableRoutes: CableRouteEdit[];
}
export interface EngineeringProfile {
  accessCopperPorts: number;
  accessFiberPorts: number;
  coreCopperPorts: number;
  coreFiberPorts: number;
  accessPoeBudgetWatts: number;
  apWatts: number;
  rackUnits: number;
  serverRackUnits: number;
}
export interface BudgetSettings {
  currency: "EUR" | "USD" | "GBP";
  unitPrices: Record<string, number>;
  laborHours: number;
  laborRate: number;
  taxPercent: number;
  contingencyPercent: number;
  notes: string;
}
export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  floors: number;
  devices: number;
  source: "ai" | "local";
}
export interface ProjectRevision {
  id: string;
  createdAt: string;
  name: string;
}
export interface RFSettings {
  band: "2.4" | "5" | "6";
  txPowerDbm: number;
  pathLossExponent: number;
  wallLossDb: number;
  floorLossDb: number;
  receiverHeight: number;
  apHeight: number;
  targetDbm: number;
  gridStep: number;
  calibrationOffsetDb: number;
}
export interface RFMeasurement {
  id: string;
  floor: number;
  x: number;
  z: number;
  rssiDbm: number;
  apId: string;
  band: RFSettings["band"];
  apX: number;
  apZ: number;
  apFloor: number;
  source: string;
  measuredAt?: string;
}
export interface Plan {
  version: 1;
  id: string;
  createdAt: string;
  source: "ai" | "local";
  brief: Brief;
  design: BuildingDesign;
  subnets: Subnet[];
  devices: Device[];
  links: Link[];
  warnings: string[];
  floorPlanReferences?: FloorPlanReference[];
  edits?: ProjectEdits;
  engineering?: EngineeringProfile;
  budget?: BudgetSettings;
  rf?: RFSettings;
  measurements?: RFMeasurement[];
  hardware?: HardwareSelection;
  radios?: APRadioProfile[];
  observedNetwork?: NetworkInventory;
}
export interface APRadioProfile {
  apId: string;
  band: RFSettings["band"];
  channel: number;
  widthMHz: 20 | 40 | 80 | 160 | 320;
  powerDbm: number;
  gainDbi: number;
  heightM: number;
  azimuthDeg: number;
  beamwidthDeg: number;
  activeClients: number;
  mbpsPerClient: number;
  noiseFloorDbm: number;
  enabled: boolean;
}
export interface HardwarePort {
  connector: "RJ45" | "SFP" | "SFP+" | "QSFP+";
  count: number;
  speedsGbps: number[];
  poe?: "af" | "at" | "bt";
  wattsPerPort?: number;
}
export interface HardwareModel {
  id: string;
  manufacturer: string;
  model: string;
  types: DeviceType[];
  source: string;
  verifiedAt: string;
  dimensionsMm: [number, number, number];
  maxWatts: number;
  rackUnits: number;
  rackCapacity?: number;
  poeBudgetWatts: number;
  ports: HardwarePort[];
  wifi?: {
    bands: RFSettings["band"][];
    gainDbi: number;
    maxTxDbm: number;
    streams: number;
    maxWidthMHz: number;
  };
  notes: string;
}
export interface OpticalModel {
  id: string;
  manufacturer: string;
  model: string;
  source: string;
  slot: "SFP" | "SFP+" | "QSFP+";
  speedsGbps: number[];
  fiber: "OM3" | "OS2";
  connector: "LC duplex" | "LC simplex";
  wavelengthNm: number;
  reachM: number;
  watts: number;
  notes: string;
}
export interface HardwareSelection {
  assignments: { deviceId: string; modelId: string }[];
  optics: { linkId: string; modelId: string }[];
  customModels: HardwareModel[];
}
export type Provider =
  "openai" | "anthropic" | "gemini" | "compatible" | "codex-cli" | "claude-cli";
export interface AISettings {
  provider: Provider;
  model: string;
  baseUrl: string;
  apiKey?: string;
  remember?: boolean;
  cliPath?: string;
}
export interface SettingsStatus {
  provider: Provider;
  model: string;
  baseUrl: string;
  hasKey: boolean;
  remembered: boolean;
  cliPath?: string;
}
export interface CLIStatus {
  provider: Provider;
  installed: boolean;
  authenticated: boolean;
  path?: string;
  version?: string;
  message: string;
}
export interface ExportFile {
  path: string;
  content: string;
}
export interface DesktopBridge {
  network: NetworkBridge;
  assistant: AssistantBridge;
  remote: RemoteBridge;
  getSettings(): Promise<SettingsStatus | null>;
  saveSettings(settings: AISettings): Promise<SettingsStatus>;
  clearSettings(): Promise<void>;
  inspectCLI(provider: Provider, cliPath?: string): Promise<CLIStatus>;
  chooseCLI(): Promise<string | null>;
  testConnection(
    settings?: AISettings,
  ): Promise<{ ok: boolean; message: string }>;
  generate(
    brief: Brief,
    repair?: { design?: BuildingDesign; feedback: string },
    floorPlans?: FloorPlanAttachment[],
  ): Promise<BuildingDesign>;
  cancelGeneration(): Promise<void>;
  saveProject(plan: Plan): Promise<boolean>;
  openProject(): Promise<Plan | null>;
  exportBundle(files: ExportFile[]): Promise<string | null>;
  listProjects(): Promise<ProjectSummary[]>;
  autosaveProject(plan: Plan): Promise<void>;
  loadWorkspaceProject(id: string): Promise<Plan>;
  listRevisions(projectId: string): Promise<ProjectRevision[]>;
  restoreRevision(projectId: string, revisionId: string): Promise<Plan>;
  storeFloorPlans(plans: FloorPlanAttachment[]): Promise<FloorPlanReference[]>;
  loadFloorPlanAsset(
    assetId: string,
  ): Promise<{ data: string; mimeType: "image/png" | "image/jpeg" } | null>;
  exportReport(html: string, suggestedName: string): Promise<boolean>;
}
declare global {
  interface Window {
    retech?: DesktopBridge;
  }
}

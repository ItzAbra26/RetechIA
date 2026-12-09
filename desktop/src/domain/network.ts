export interface NetworkScan {
  id: string;
  cidr: string;
  ports: number[];
  startedAt: string;
  finishedAt: string;
  addresses: number;
  responding: number;
}
export interface SNMPInventory {
  sysName: string;
  sysDescr: string;
  interfaces: {
    index: number;
    name: string;
    status: number;
    speedMbps: number;
  }[];
  vlans: { id: number; name: string; ports: number[]; untagged: number[] }[];
  neighbors: {
    protocol: "LLDP" | "CDP";
    localPort: string;
    remoteName: string;
    remotePort: string;
  }[];
  notes: string[];
  observedAt: string;
  source: string;
}
export interface ObservedHost {
  id: string;
  scanId: string;
  ip: string;
  hostname?: string;
  mac?: string;
  interface?: string;
  ports: { port: number; state: "open" | "refused" }[];
  observedAt: string;
  source: string;
  deviceId?: string;
  snmp?: SNMPInventory;
}
export interface NetworkInventory {
  scans: NetworkScan[];
  hosts: ObservedHost[];
}
export interface SNMPCredentials {
  host: string;
  port: number;
  version: "2c" | "3";
  community: string;
  username: string;
  authProtocol: "sha256" | "sha";
  authPassword: string;
  privPassword: string;
  context: string;
}
export interface NetworkBridge {
  scan(input: {
    cidr: string;
    ports: number[];
    timeoutMs: number;
  }): Promise<{ scan: NetworkScan; hosts: ObservedHost[] }>;
  snmp(input: SNMPCredentials): Promise<SNMPInventory>;
  cancel(): Promise<void>;
  onProgress(
    listener: (event: {
      completed: number;
      total: number;
      scanId: string;
    }) => void,
  ): () => void;
}

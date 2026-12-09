export interface ConnectionProfile {
  id: string;
  projectId: string;
  deviceId?: string;
  label: string;
  host: string;
  port: number;
  rdpPort: number;
  username: string;
  auth: "password" | "key" | "agent";
  platform: "linux" | "windows" | "routeros";
  keyPath: string;
  credentialStored: boolean;
  credentialAvailable: boolean;
  updatedAt: string;
}
export type ConnectionInput = Omit<
  ConnectionProfile,
  "id" | "credentialStored" | "credentialAvailable" | "updatedAt"
> & { id?: string; password?: string; passphrase?: string; remember?: boolean };
export interface HostKeyChallenge {
  host: string;
  port: number;
  fingerprint: string;
  previous: string | null;
}
export interface RemoteEvent {
  type: "data" | "closed" | "error" | "health" | "alert" | "metrics" | "rdp";
  sessionId?: string;
  profileId?: string;
  seq?: number;
  data?: string;
  message?: string;
  reachable?: boolean;
  latencyMs?: number;
  reason?: string;
  checkedAt?: string;
  cpuPercent?: number;
  memoryPercent?: number;
  diskPercent?: number;
  uptime?: string;
  load?: string;
  source?: string;
  state?: number;
}
export interface ConfigurationBackup {
  id: string;
  profileId: string;
  kind: "file" | "routeros";
  file: string;
  label: string;
  host: string;
  port: number;
  username: string;
  createdAt: string;
  size: number;
  sha256: string;
  preview?: string;
  truncated?: boolean;
}
export interface ServicePlan {
  command: string;
  change: boolean;
  title: string;
  host: string;
  username: string;
}
export interface CommandResult {
  command: string;
  output: string;
  exitCode: number | null;
  startedAt: string;
  finishedAt: string;
}
export interface AuditEvent {
  id: string;
  profileId: string;
  action: string;
  exitCode: number | null;
  at: string;
}
export interface RemoteFile {
  name: string;
  size: number;
  modifiedAt: number;
  isDirectory: boolean;
  isFile: boolean;
}
export interface RemoteBridge {
  list(projectId: string): Promise<ConnectionProfile[]>;
  save(input: ConnectionInput): Promise<ConnectionProfile>;
  remove(id: string): Promise<void>;
  connect(id: string): Promise<{
    sessionId?: string;
    profile?: ConnectionProfile;
    challenge?: HostKeyChallenge;
  }>;
  trust(id: string, fingerprint: string): Promise<void>;
  sessions(): Promise<{ id: string; profileId: string }[]>;
  history(id: string): Promise<RemoteEvent[]>;
  write(id: string, data: string): Promise<void>;
  resize(id: string, cols: number, rows: number): Promise<void>;
  disconnect(id: string): Promise<void>;
  execute(id: string, command: string, title?: string): Promise<CommandResult>;
  diagnose(id: string): Promise<CommandResult>;
  servicePlan(id: string, name: string, action: string): Promise<ServicePlan>;
  logs(
    id: string,
    source: string,
    name: string,
    lines: number,
  ): Promise<CommandResult>;
  health(id: string): Promise<RemoteEvent>;
  healthHistory(id: string): Promise<RemoteEvent[]>;
  backups(id: string): Promise<ConfigurationBackup[]>;
  createBackup(
    id: string,
    kind: "file" | "routeros",
    file: string,
    label: string,
  ): Promise<ConfigurationBackup>;
  previewBackup(id: string): Promise<ConfigurationBackup>;
  restoreBackup(
    session: string,
    id: string,
    confirmed: boolean,
  ): Promise<CommandResult & { before: string; note?: string }>;
  removeBackup(id: string): Promise<void>;
  exportBackup(id: string): Promise<boolean>;
  audit(projectId: string): Promise<AuditEvent[]>;
  probe(id: string): Promise<RemoteEvent>;
  monitor(id: string, interval?: number): Promise<void>;
  stopMonitor(id: string): Promise<void>;
  monitors(): Promise<string[]>;
  rdp(id: string): Promise<boolean>;
  startDesktop(
    id: string,
    input: { username: string; password: string; clipboard: boolean },
  ): Promise<boolean>;
  desktopBounds(input: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  }): Promise<void>;
  stopDesktop(): Promise<void>;
  chooseKey(): Promise<string | null>;
  files(id: string, directory: string): Promise<RemoteFile[]>;
  download(id: string, file: string): Promise<boolean>;
  upload(id: string, directory: string, overwrite?: boolean): Promise<boolean>;
  onEvent(listener: (event: RemoteEvent) => void): () => void;
}

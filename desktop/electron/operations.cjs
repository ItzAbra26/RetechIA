"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { randomUUID, createHash } = require("node:crypto");
const { StringDecoder } = require("node:string_decoder");
const { SSHClient } = require("./dependencies.cjs");
const { atomicWriteFile } = require("./workspace.cjs");

const string = (value, max = 200) => {
  if (typeof value !== "string" || value.length > max || /[\0\r\n]/.test(value))
    throw new Error("Un campo de conexión no es válido.");
  return value.trim();
};
const identifier = (value) => {
  if (typeof value !== "string" || !/^[a-f0-9-]{36}$/i.test(value))
    throw new Error("Identificador de conexión no válido.");
  return value;
};
function host(value) {
  value = string(value, 253);
  if (
    !value ||
    !(
      net.isIP(value) ||
      /^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(value)
    )
  )
    throw new Error(
      "Introduce una IP o un nombre de equipo, sin URL ni usuario.",
    );
  return value;
}
function port(value, fallback = 22) {
  const result = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(result) || result < 1 || result > 65535)
    throw new Error("El puerto debe estar entre 1 y 65535.");
  return result;
}
const ps = (command) =>
  `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(command, "utf16le").toString("base64")}`;
const DIAGNOSTICS = {
  linux:
    "printf '\\n--- EQUIPO ---\\n'; uname -a; printf '\\n--- CARGA ---\\n'; uptime; printf '\\n--- DISCO ---\\n'; df -h; printf '\\n--- MEMORIA ---\\n'; free -m; printf '\\n--- RED ---\\n'; ip -brief address; ip route; printf '\\n--- DNS ---\\n'; cat /etc/resolv.conf; printf '\\n--- SERVICIOS FALLIDOS ---\\n'; systemctl --failed --no-pager",
  windows: ps(
    "$ErrorActionPreference='Continue';'--- EQUIPO ---';Get-CimInstance Win32_OperatingSystem|Select-Object Caption,LastBootUpTime,FreePhysicalMemory,TotalVisibleMemorySize|Format-List;'--- DISCOS ---';Get-PSDrive -PSProvider FileSystem|Format-Table Name,Used,Free;'--- RED ---';Get-NetIPConfiguration|Format-List;'--- DNS ---';Get-DnsClientServerAddress|Format-Table InterfaceAlias,AddressFamily,ServerAddresses;'--- SERVICIOS AUTOMATICOS DETENIDOS ---';Get-CimInstance Win32_Service|Where-Object {$_.StartMode -eq 'Auto' -and $_.State -ne 'Running'}|Select-Object Name,State|Format-Table",
  ),
  routeros:
    '/system resource print; /interface print terse; /ip address print terse; /ip route print terse; /ip dns print; /log print where topics~"error|warning"',
};

function tcpProbe(target, targetPort, timeoutMs = 1800) {
  return new Promise((resolve) => {
    const started = Date.now(),
      socket = net.createConnection({ host: target, port: targetPort });
    let done = false;
    const finish = (reachable, reason) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({
        reachable,
        latencyMs: Date.now() - started,
        reason,
        checkedAt: new Date().toISOString(),
      });
    };
    socket.setTimeout(timeoutMs, () =>
      finish(false, "Tiempo de espera agotado"),
    );
    socket.once("connect", () => finish(true, "Puerto accesible"));
    socket.once("error", (error) =>
      finish(
        false,
        error.code === "ECONNREFUSED"
          ? "Conexión rechazada"
          : "Sin acceso al servicio",
      ),
    );
  });
}

class Operations {
  constructor(
    userData,
    { encrypt, decrypt, canEncrypt, emit, dialog, window } = {},
  ) {
    this.root = path.join(userData, "operations");
    this.encrypt = encrypt;
    this.decrypt = decrypt;
    this.canEncrypt = canEncrypt;
    this.emit = emit || (() => {});
    this.dialog = dialog;
    this.window = window;
    this.secrets = new Map();
    this.sessions = new Map();
    this.monitors = new Map();
    this.connecting = new Set();
    this.queue = Promise.resolve();
    this.state = null;
    this.observations = new Map();
  }
  async load() {
    if (this.state) return this.state;
    await fs.mkdir(this.root, { recursive: true });
    try {
      const file = path.join(this.root, "connections.json"),
        stat = await fs.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 3_000_000)
        throw new Error("Archivo de conexiones no válido.");
      const state = JSON.parse(await fs.readFile(file, "utf8"));
      if (
        state.version !== 1 ||
        !Array.isArray(state.profiles) ||
        state.profiles.length > 500 ||
        !Array.isArray(state.audit) ||
        !state.hostKeys
      )
        throw new Error("Biblioteca de conexiones incompatible.");
      this.state = state;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      this.state = { version: 1, profiles: [], hostKeys: {}, audit: [] };
    }
    return this.state;
  }
  update(mutate) {
    const pending = this.queue
      .catch(() => {})
      .then(async () => {
        const next = structuredClone(await this.load()),
          result = await mutate(next);
        if (Buffer.byteLength(JSON.stringify(next), "utf8") > 3_000_000)
          throw new Error(
            "La biblioteca de mantenimiento supera 3 MB. Elimina perfiles o copias que ya no uses.",
          );
        await atomicWriteFile(
          path.join(this.root, "connections.json"),
          JSON.stringify(next),
        );
        this.state = next;
        return result;
      });
    this.queue = pending;
    return pending;
  }
  publicProfile(profile) {
    const { encryptedSecret, ...publicData } = profile;
    return {
      ...publicData,
      credentialStored: Boolean(encryptedSecret),
      credentialAvailable: Boolean(
        encryptedSecret ||
        this.secrets.has(profile.id) ||
        profile.auth === "agent",
      ),
    };
  }
  async list(projectId) {
    const state = await this.load();
    return state.profiles
      .filter((p) => p.projectId === projectId)
      .map((p) => this.publicProfile(p));
  }
  async profile(id) {
    identifier(id);
    const profile = (await this.load()).profiles.find((p) => p.id === id);
    if (!profile) throw new Error("La conexión ya no existe.");
    return profile;
  }
  async save(input) {
    if (!input || typeof input !== "object")
      throw new Error("Conexión no válida.");
    const id = input.id ? identifier(input.id) : randomUUID(),
      projectId = string(input.projectId, 100),
      label = string(input.label, 100),
      target = host(input.host),
      username = string(input.username || "", 100);
    if (!projectId || !label)
      throw new Error("Indica proyecto y nombre de la conexión.");
    if (
      !["linux", "windows", "routeros"].includes(input.platform) ||
      !["password", "key", "agent"].includes(input.auth)
    )
      throw new Error("Tipo de sistema o autenticación no válido.");
    const keyPath = string(input.keyPath || "", 1000);
    if (keyPath && (!path.isAbsolute(keyPath) || /^\\\\/.test(keyPath)))
      throw new Error("Selecciona una clave privada local.");
    const password = typeof input.password === "string" ? input.password : "",
      passphrase = typeof input.passphrase === "string" ? input.passphrase : "";
    if (password.length > 4096 || passphrase.length > 4096)
      throw new Error("Credencial demasiado larga.");
    let encryptedSecret;
    if (input.remember && (password || passphrase)) {
      if (!(await this.canEncrypt()))
        throw new Error(
          "No está disponible el cifrado del sistema. Usa las credenciales solo durante esta sesión.",
        );
      encryptedSecret = (
        await this.encrypt(JSON.stringify({ password, passphrase }))
      ).toString("base64");
    }
    return this.update(async (state) => {
      const previous = state.profiles.find((p) => p.id === id);
      if (!previous && state.profiles.length >= 500)
        throw new Error("La biblioteca admite hasta 500 conexiones.");
      const sameIdentity =
        previous &&
        previous.host === target &&
        previous.username === username &&
        previous.port === port(input.port) &&
        previous.auth === input.auth &&
        previous.platform === input.platform &&
        previous.keyPath === keyPath;
      if (previous && !sameIdentity) {
        await this.disconnectProfile(id);
        this.stopMonitor(id);
        this.observations.delete(id);
      }
      if (
        sameIdentity &&
        previous.encryptedSecret &&
        input.remember === false &&
        !(password || passphrase)
      )
        this.secrets.set(id, await this.credentials(previous));
      const profile = {
        id,
        projectId,
        label,
        host: target,
        port: port(input.port),
        rdpPort: port(input.rdpPort, 3389),
        username,
        auth: input.auth,
        platform: input.platform,
        keyPath,
        ...(input.deviceId ? { deviceId: string(input.deviceId, 100) } : {}),
        ...(encryptedSecret
          ? { encryptedSecret }
          : sameIdentity && input.remember !== false && previous.encryptedSecret
            ? { encryptedSecret: previous.encryptedSecret }
            : {}),
        updatedAt: new Date().toISOString(),
      };
      if (password || passphrase)
        this.secrets.set(id, { password, passphrase });
      else if (!sameIdentity) this.secrets.delete(id);
      state.profiles = [...state.profiles.filter((p) => p.id !== id), profile];
      return this.publicProfile(profile);
    });
  }
  async remove(id) {
    await this.disconnectProfile(id);
    this.stopMonitor(id);
    this.secrets.delete(id);
    await this.update((state) => {
      state.profiles = state.profiles.filter((p) => p.id !== identifier(id));
    });
  }
  async credentials(profile) {
    if (this.secrets.has(profile.id)) return this.secrets.get(profile.id);
    if (profile.encryptedSecret) {
      if (!(await this.canEncrypt()))
        throw new Error(
          "No se pueden descifrar las credenciales en este perfil.",
        );
      return JSON.parse(
        await this.decrypt(Buffer.from(profile.encryptedSecret, "base64")),
      );
    }
    return {};
  }
  async trust(id, fingerprint) {
    const profile = await this.profile(id);
    if (
      typeof fingerprint !== "string" ||
      !/^SHA256:[a-zA-Z0-9+/]{43}$/.test(fingerprint)
    )
      throw new Error("Huella SSH no válida.");
    await this.update((state) => {
      state.hostKeys[`${profile.host.toLowerCase()}:${profile.port}`] =
        fingerprint;
    });
  }
  async connect(id) {
    const existing = [...this.sessions.values()].find(
      (session) => session.profileId === id,
    );
    if (existing)
      return {
        sessionId: existing.id,
        profile: this.publicProfile(await this.profile(id)),
      };
    if (this.sessions.size + this.connecting.size >= 12)
      throw new Error(
        "Cierra una sesión antes de abrir otra; máximo 12 sesiones simultáneas.",
      );
    const profile = await this.profile(id),
      secret = await this.credentials(profile),
      state = await this.load();
    if (!profile.username)
      throw new Error("Introduce el usuario SSH de este equipo.");
    const configuration = {
      host: profile.host,
      port: profile.port,
      username: profile.username,
      readyTimeout: 18000,
      keepaliveInterval: 15000,
    };
    if (profile.auth === "password") {
      if (!secret.password)
        throw new Error("Introduce la contraseña de esta conexión.");
      configuration.password = secret.password;
    } else if (profile.auth === "key") {
      if (!profile.keyPath) throw new Error("Elige la clave privada.");
      const stat = await fs.stat(profile.keyPath);
      if (!stat.isFile() || stat.size > 1_000_000)
        throw new Error("La clave privada no es válida o supera 1 MB.");
      configuration.privateKey = await fs.readFile(profile.keyPath);
      if (secret.passphrase) configuration.passphrase = secret.passphrase;
    } else
      configuration.agent =
        process.env.SSH_AUTH_SOCK ||
        (process.platform === "win32"
          ? "\\\\.\\pipe\\openssh-ssh-agent"
          : undefined);
    if (profile.auth === "agent" && !configuration.agent)
      throw new Error("No se encuentra un agente SSH activo.");
    const known =
      state.hostKeys[`${profile.host.toLowerCase()}:${profile.port}`];
    let challenge;
    configuration.hostVerifier = (key) => {
      const fingerprint =
        "SHA256:" +
        createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
      if (known === fingerprint) return true;
      challenge = {
        fingerprint,
        previous: known || null,
        host: profile.host,
        port: profile.port,
      };
      return false;
    };
    const client = new SSHClient(),
      sessionId = randomUUID();
    this.connecting.add(client);
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        this.connecting.delete(client);
        client.end();
        if (challenge) resolve({ challenge });
        else
          reject(
            new Error(
              /authentication/i.test(error.message)
                ? "SSH rechazó la autenticación. Revisa usuario y credencial."
                : `No se pudo conectar por SSH a ${profile.host}:${profile.port}. Comprueba acceso y servicio.`,
            ),
          );
      };
      client.on("error", (error) => {
        if (!settled) fail(error);
        else
          this.emit({
            sessionId,
            type: "error",
            message: "La conexión SSH se ha interrumpido.",
          });
      });
      client.on("close", () => {
        this.connecting.delete(client);
        if (!settled) fail(new Error("Conexión cerrada"));
        const session = this.sessions.get(sessionId);
        if (session) {
          this.sessions.delete(sessionId);
          this.emit({ sessionId, type: "closed" });
        }
      });
      client.once("ready", () =>
        client.shell(
          { term: "xterm-256color", cols: 100, rows: 30 },
          (error, stream) => {
            if (error) return fail(error);
            const session = {
              id: sessionId,
              profileId: profile.id,
              client,
              stream,
              events: [],
              size: 0,
              sequence: 0,
              decoder: new StringDecoder("utf8"),
            };
            this.sessions.set(sessionId, session);
            this.connecting.delete(client);
            const receive = (data) => {
              const text = session.decoder.write(data);
              if (!text) return;
              const event = {
                sessionId,
                type: "data",
                seq: ++session.sequence,
                data: text,
              };
              session.events.push(event);
              session.size += Buffer.byteLength(text);
              while (session.size > 1_000_000 && session.events.length > 1)
                session.size -= Buffer.byteLength(session.events.shift().data);
              this.emit(event);
            };
            stream.on("data", receive);
            stream.stderr.on("data", receive);
            stream.on("close", () => client.end());
            settled = true;
            resolve({ sessionId, profile: this.publicProfile(profile) });
            void this.audit(profile.id, "Conexión SSH establecida").catch(
              () => {},
            );
          },
        ),
      );
      try {
        client.connect(configuration);
      } catch (error) {
        fail(error);
      }
    });
  }
  session(id) {
    identifier(id);
    const session = this.sessions.get(id);
    if (!session) throw new Error("La sesión SSH está cerrada.");
    return session;
  }
  history(id) {
    return this.session(id).events;
  }
  listSessions() {
    return [...this.sessions.values()].map((session) => ({
      id: session.id,
      profileId: session.profileId,
    }));
  }
  write(id, data) {
    if (typeof data !== "string" || Buffer.byteLength(data) > 65536)
      throw new Error("Entrada de terminal demasiado grande.");
    this.session(id).stream.write(data);
  }
  resize(id, cols, rows) {
    if (
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < 10 ||
      cols > 500 ||
      rows < 5 ||
      rows > 200
    )
      throw new Error("Dimensiones de terminal no válidas.");
    this.session(id).stream.setWindow(rows, cols, 0, 0);
  }
  disconnect(id) {
    const session = this.sessions.get(id);
    if (session) {
      session.stream.end();
      session.client.end();
      this.sessions.delete(id);
      this.emit({ sessionId: id, type: "closed" });
    }
  }
  async disconnectProfile(id) {
    for (const session of this.sessions.values())
      if (session.profileId === id) this.disconnect(session.id);
  }
  async execute(sessionId, command, title = "Comando manual", record = true) {
    if (
      typeof command !== "string" ||
      !command.trim() ||
      command.length > 20000 ||
      command.includes("\0")
    )
      throw new Error("El comando remoto no es válido.");
    const session = this.session(sessionId),
      startedAt = new Date().toISOString();
    const result = await new Promise((resolve, reject) => {
      let stream,
        settled = false,
        output = "",
        bytes = 0;
      const decoder = new StringDecoder("utf8");
      const finish = (error, code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) {
          stream?.close();
          reject(error);
        } else
          resolve({
            command,
            output: output + decoder.end(),
            exitCode: code ?? null,
            startedAt,
            finishedAt: new Date().toISOString(),
          });
      };
      const timer = setTimeout(
        () =>
          finish(
            new Error(
              "El comando excedió 45 segundos. La sesión sigue disponible; revisa si el proceso continúa en el servidor.",
            ),
          ),
        45000,
      );
      session.client.exec(command, (error, channel) => {
        if (error) return finish(new Error("El servidor rechazó el comando."));
        stream = channel;
        const receive = (data) => {
          bytes += data.length;
          if (bytes > 2_000_000)
            return finish(
              new Error("El resultado supera 2 MB; limita la consulta."),
            );
          output += decoder.write(data);
        };
        channel.on("data", receive);
        channel.stderr.on("data", receive);
        channel.once("error", () =>
          finish(new Error("No se pudo leer el resultado remoto.")),
        );
        channel.once("close", (code) => finish(null, code));
      });
    });
    if (record)
      this.observations.set(session.profileId, {
        ...result,
        output: result.output.slice(0, 80000),
      });
    if (record)
      await this.audit(session.profileId, string(title, 150), result.exitCode);
    return result;
  }
  async diagnose(sessionId) {
    const session = this.session(sessionId),
      profile = await this.profile(session.profileId);
    return this.execute(
      sessionId,
      DIAGNOSTICS[profile.platform],
      `Diagnóstico ${profile.platform}`,
    );
  }
  async audit(profileId, action, exitCode) {
    await this.update((state) => {
      state.audit = [
        {
          id: randomUUID(),
          profileId,
          action,
          exitCode: exitCode ?? null,
          at: new Date().toISOString(),
        },
        ...state.audit,
      ].slice(0, 2000);
    });
  }
  async auditLog(projectId) {
    const state = await this.load(),
      ids = new Set(
        state.profiles
          .filter((p) => p.projectId === projectId)
          .map((p) => p.id),
      );
    return state.audit.filter((event) => ids.has(event.profileId));
  }
  async probe(id) {
    const profile = await this.profile(id);
    return {
      type: "health",
      ...(await tcpProbe(profile.host, profile.port)),
      profileId: id,
    };
  }
  async startMonitor(id, intervalSeconds = 30) {
    await this.profile(id);
    if (
      !Number.isInteger(intervalSeconds) ||
      intervalSeconds < 10 ||
      intervalSeconds > 3600
    )
      throw new Error("El intervalo debe ser de 10 a 3600 segundos.");
    this.stopMonitor(id);
    let busy = false,
      last = null,
      lastMetrics = null;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const result = await this.probe(id);
        this.emit({ type: "health", ...result });
        const session = [...this.sessions.values()].find(
          (s) => s.profileId === id,
        );
        if (
          result.reachable &&
          session &&
          this.maintenance &&
          intervalSeconds >= 30
        ) {
          try {
            const metrics = await this.maintenance.health(session.id);
            this.emit(metrics);
            await this.update((state) => {
              state.healthHistory = [
                metrics,
                ...(state.healthHistory || []),
              ].slice(0, 2000);
            });
            const critical = ["cpuPercent", "memoryPercent", "diskPercent"]
              .filter((key) => metrics[key] >= 90)
              .join(",");
            if ((lastMetrics===null && critical) || (lastMetrics !== null && critical !== lastMetrics)) {
              const text = critical
                ? `Alerta de recursos: ${critical}`
                : "Recursos por debajo del umbral de alerta";
              await this.audit(id, text);
              this.emit({
                type: "alert",
                profileId: id,
                message: text,
                checkedAt: metrics.checkedAt,
              });
            }
            lastMetrics = critical;
          } catch (error) {
            this.emit({
              type: "metrics",
              profileId: id,
              reason: "Métricas no disponibles en esta consulta",
              checkedAt: new Date().toISOString(),
            });
          }
        }
        if (last !== null && last !== result.reachable) {
          await this.audit(
            id,
            result.reachable
              ? "Servicio accesible de nuevo"
              : "Alerta: servicio no accesible",
          );
          this.emit({
            type: "alert",
            profileId: id,
            message: result.reachable
              ? "Servicio recuperado"
              : "Servicio no accesible",
          });
        }
        last = result.reachable;
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(
      () => check().catch(() => {}),
      intervalSeconds * 1000,
    );
    this.monitors.set(id, timer);
    await check();
  }
  stopMonitor(id) {
    if (this.monitors.has(id)) {
      clearInterval(this.monitors.get(id));
      this.monitors.delete(id);
    }
  }
  async rdp(id) {
    const profile = await this.profile(id);
    if (process.platform !== "win32")
      throw new Error("El cliente RDP nativo requiere Windows.");
    const executable = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "mstsc.exe",
    );
    const child = spawn(
      executable,
      [
        `/v:${net.isIP(profile.host) === 6 ? `[${profile.host}]` : profile.host}:${profile.rdpPort}`,
        "/prompt",
      ],
      { shell: false, windowsHide: false, detached: true, stdio: "ignore" },
    );
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", () =>
        reject(new Error("No se pudo abrir Escritorio remoto de Windows.")),
      );
    });
    child.unref();
    await this.audit(id, "Cliente RDP nativo abierto");
    return true;
  }
  sftp(sessionId) {
    return new Promise((resolve, reject) =>
      this.session(sessionId).client.sftp((error, client) =>
        error
          ? reject(new Error("El servidor no permite SFTP."))
          : resolve(client),
      ),
    );
  }
  remotePath(value) {
    if (
      typeof value !== "string" ||
      !value ||
      value.length > 4096 ||
      /[\0\r\n]/.test(value)
    )
      throw new Error("Ruta remota no válida.");
    return value;
  }
  async listFiles(sessionId, remotePath) {
    const sftp = await this.sftp(sessionId);
    try {
      return await new Promise((resolve, reject) =>
        sftp.readdir(this.remotePath(remotePath), (error, rows) =>
          error
            ? reject(new Error("No se pudo leer la carpeta remota."))
            : resolve(
                rows.slice(0, 2000).map((row) => ({
                  name: row.filename,
                  size: row.attrs.size,
                  modifiedAt: row.attrs.mtime,
                  isDirectory: row.attrs.isDirectory(),
                  isFile: row.attrs.isFile(),
                })),
              ),
        ),
      );
    } finally {
      sftp.end();
    }
  }
  async download(sessionId, remotePath) {
    const source = this.remotePath(remotePath),
      sftp = await this.sftp(sessionId);
    try {
      const stat = await new Promise((resolve, reject) =>
        sftp.lstat(source, (error, value) =>
          error
            ? reject(new Error("No se pudo leer el archivo remoto."))
            : resolve(value),
        ),
      );
      if (!stat.isFile() || stat.size > 50_000_000)
        throw new Error("Selecciona un archivo regular de hasta 50 MB.");
      const result = await this.dialog.showSaveDialog(this.window(), {
        title: "Descargar archivo remoto",
        defaultPath: path.posix.basename(source).replace(/[<>:"\\|?*]/g, "_"),
      });
      if (result.canceled || !result.filePath) return false;
      const chunks = [];
      let size = 0;
      await new Promise((resolve, reject) => {
        const reader = sftp.createReadStream(source);
        reader.on("data", (chunk) => {
          size += chunk.length;
          if (size > 50_000_000) {
            reader.destroy();
            reject(new Error("El archivo remoto supera 50 MB."));
          } else chunks.push(chunk);
        });
        reader.once("error", () => reject(new Error("Falló la descarga.")));
        reader.once("end", resolve);
      });
      await atomicWriteFile(result.filePath, Buffer.concat(chunks));
      await this.audit(
        this.session(sessionId).profileId,
        "Archivo descargado por SFTP",
      );
      return true;
    } finally {
      sftp.end();
    }
  }
  async upload(sessionId, remoteDirectory, overwrite = false) {
    const directory = this.remotePath(remoteDirectory),
      result = await this.dialog.showOpenDialog(this.window(), {
        title: "Subir archivo por SFTP",
        properties: ["openFile"],
      });
    if (result.canceled) return false;
    const file = result.filePaths[0],
      stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > 50_000_000)
      throw new Error("Selecciona un archivo de hasta 50 MB.");
    const content = await fs.readFile(file);
    if (content.length > 50_000_000)
      throw new Error("El archivo ha superado 50 MB.");
    const target = path.posix.join(directory, path.basename(file)),
      sftp = await this.sftp(sessionId);
    try {
      await new Promise((resolve, reject) => {
        const writer = sftp.createWriteStream(target, {
          flags: overwrite ? "w" : "wx",
          mode: 0o600,
        });
        writer.once("error", () =>
          reject(
            new Error(
              "No se pudo subir el archivo. Si ya existe, activa la sustitución explícita.",
            ),
          ),
        );
        writer.once("close", resolve);
        writer.end(content);
      });
      await this.audit(
        this.session(sessionId).profileId,
        "Archivo subido por SFTP",
      );
      return true;
    } finally {
      sftp.end();
    }
  }
  async chooseKey() {
    const result = await this.dialog.showOpenDialog(this.window(), {
      title: "Seleccionar clave privada SSH",
      properties: ["openFile"],
    });
    return result.canceled ? null : result.filePaths[0];
  }
  close() {
    for (const id of this.monitors.keys()) this.stopMonitor(id);
    for (const client of this.connecting) client.end();
    for (const id of this.sessions.keys()) this.disconnect(id);
    this.secrets.clear();
    return this.queue;
  }
}
module.exports = { Operations, tcpProbe, DIAGNOSTICS };

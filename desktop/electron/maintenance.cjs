"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { atomicWriteFile } = require("./workspace.cjs");
const MAX = 10_000_000;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const uuid = (value) => {
  if (typeof value !== "string" || !/^[a-f0-9-]{36}$/i.test(value))
    throw new Error("Identificador de copia no válido.");
  return value;
};
const ps = (command) =>
  `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(command, "utf16le").toString("base64")}`;
const call = (client, method, ...args) =>
  new Promise((resolve, reject) =>
    client[method](...args, (error, result) =>
      error
        ? reject(new Error(`SFTP: no se pudo completar ${method}.`))
        : resolve(result),
    ),
  );
async function readFile(client, file) {
  const attrs = await call(client, "lstat", file);
  if (!attrs.isFile() || attrs.size > MAX)
    throw new Error("La copia admite un archivo regular de hasta 10 MB.");
  const data = await new Promise((resolve, reject) => {
    const reader = client.createReadStream(file),
      chunks = [];
    let size = 0;
    const timer = setTimeout(
      () => reader.destroy(new Error("Tiempo de lectura agotado.")),
      45000,
    );
    reader.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX) reader.destroy(new Error("El archivo supera 10 MB."));
      else chunks.push(chunk);
    });
    reader.once("error", reject);
    reader.once("end", () => resolve(Buffer.concat(chunks)));
    reader.once("close", () => clearTimeout(timer));
  });
  return { data, attrs };
}
async function writeFile(client, target, data, exclusive = true, mode = 0o600) {
  await new Promise((resolve, reject) => {
    const writer = client.createWriteStream(target, {
      flags: exclusive ? "wx" : "w",
      mode,
    });
    const timer = setTimeout(
      () => writer.destroy(new Error("Tiempo de escritura agotado.")),
      45000,
    );
    writer.once("error", reject);
    writer.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    writer.end(data);
  });
}
class Maintenance {
  constructor(operations) {
    this.ops = operations;
    this.root = path.join(operations.root, "backups");
  }
  async list(profileId) {
    await this.ops.profile(profileId);
    return (
      (await this.ops.load()).backups?.filter(
        (b) => b.profileId === profileId,
      ) || []
    );
  }
  async save(profile, kind, file, data, label, attrs) {
    if (!(await this.ops.canEncrypt()))
      throw new Error(
        "La protección del sistema no está disponible para guardar la copia.",
      );
    const state = await this.ops.load();
    if ((state.backups?.length || 0) >= 500)
      throw new Error(
        "La biblioteca admite 500 copias. Elimina las que ya no necesites.",
      );
    if (data.length > MAX) throw new Error("La copia supera 10 MB.");
    const meta = {
      id: randomUUID(),
      profileId: profile.id,
      kind,
      file: kind === "file" ? file : "export-routeros.rsc",
      label: String(label || "Copia de configuración").slice(0, 150),
      host: profile.host,
      port: profile.port,
      username: profile.username,
      createdAt: new Date().toISOString(),
      size: data.length,
      sha256: hash(data),
      mode: attrs?.mode,
      uid: attrs?.uid,
      gid: attrs?.gid,
    };
    await fs.mkdir(this.root, { recursive: true });
    const target = path.join(this.root, `${meta.id}.json`),
      encrypted = await this.ops.encrypt(data.toString("base64"));
    await atomicWriteFile(
      target,
      JSON.stringify({ version: 1, data: encrypted.toString("base64") }),
    );
    try {
      await this.ops.update((s) => {
        s.backups = [meta, ...(s.backups || [])];
      });
    } catch (e) {
      await fs.unlink(target).catch(() => {});
      throw e;
    }
    await this.ops.audit(profile.id, `Copia cifrada creada: ${meta.label}`);
    return meta;
  }
  async create(sessionId, kind, file, label) {
    const session = this.ops.session(sessionId),
      profile = await this.ops.profile(session.profileId);
    if (kind === "routeros") {
      if (profile.platform !== "routeros")
        throw new Error("Selecciona una conexión RouterOS.");
      const result = await this.ops.execute(
        sessionId,
        "/export terse",
        "Exportar configuración RouterOS",
      );
      if (result.exitCode !== 0 || !result.output.trim())
        throw new Error("No se pudo exportar la configuración RouterOS.");
      return this.save(profile, kind, "", Buffer.from(result.output), label);
    }
    if (kind !== "file") throw new Error("Tipo de copia no admitido.");
    const client = await this.ops.sftp(sessionId);
    try {
      const { data, attrs } = await readFile(client, this.ops.remotePath(file));
      return await this.save(profile, kind, file, data, label, attrs);
    } finally {
      client.end();
    }
  }
  async contents(id) {
    uuid(id);
    const meta = (await this.ops.load()).backups?.find((b) => b.id === id);
    if (!meta) throw new Error("La copia ya no existe.");
    const file = path.join(this.root, `${id}.json`),
      stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 20_000_000)
      throw new Error("La copia local no es válida.");
    const saved = JSON.parse(await fs.readFile(file, "utf8"));
    if (saved.version !== 1 || typeof saved.data !== "string")
      throw new Error("Formato de copia no válido.");
    const data = Buffer.from(
      await this.ops.decrypt(Buffer.from(saved.data, "base64")),
      "base64",
    );
    if (data.length > MAX || hash(data) !== meta.sha256)
      throw new Error("La integridad de la copia no coincide.");
    return { meta, data };
  }
  async preview(id) {
    const { meta, data } = await this.contents(id);
    const text = data.subarray(0, 20000).toString("utf8");
    return {
      ...meta,
      preview: text.includes("\0")
        ? "Archivo binario: la recuperación sustituirá sus bytes."
        : text,
      truncated: data.length > 20000,
    };
  }
  async restore(sessionId, id, confirmed) {
    if (confirmed !== true)
      throw new Error("Revisa el destino antes de restaurar.");
    const session = this.ops.session(sessionId),
      profile = await this.ops.profile(session.profileId),
      { meta, data } = await this.contents(id);
    if (
      meta.profileId !== profile.id ||
      meta.host !== profile.host ||
      meta.port !== profile.port ||
      meta.username !== profile.username
    )
      throw new Error(
        "La copia corresponde a otra conexión o el destino ha cambiado.",
      );
    const before = await this.create(
      sessionId,
      meta.kind,
      meta.file,
      "Antes de restaurar",
    );
    if (meta.kind === "routeros") {
      const client = await this.ops.sftp(sessionId),
        name = `retech-restore-${randomUUID()}.rsc`;
      try {
        await writeFile(client, name, data);
        const result = await this.ops.execute(
          sessionId,
          `/import file-name="${name}"`,
          "Restaurar exportación RouterOS",
        );
        return {
          before: before.id,
          ...result,
          note: "Importación de texto: no borra reglas previas ni restaura secretos omitidos por /export. Revisa la salida y posibles cambios parciales.",
        };
      } finally {
        await call(client, "unlink", name).catch(() => {});
        client.end();
      }
    }
    const client = await this.ops.sftp(sessionId),
      temporary = `${meta.file}.retech-${randomUUID()}.tmp`;
    try {
      const current = await call(client, "lstat", meta.file);
      if (!current.isFile())
        throw new Error("El destino no es un archivo regular.");
      await writeFile(client, temporary, data, true, current.mode & 0o777);
      if (Number.isInteger(current.uid) && Number.isInteger(current.gid))
        await call(client, "chown", temporary, current.uid, current.gid);
      if (typeof client.ext_openssh_rename !== "function")
        throw new Error(
          "El servidor no permite sustitución atómica; usa la copia y recuperación manual.",
        );
      await call(client, "ext_openssh_rename", temporary, meta.file);
      const restored = await readFile(client, meta.file);
      if (hash(restored.data) !== meta.sha256)
        throw new Error("La verificación del archivo restaurado no coincide.");
      await this.ops.audit(
        profile.id,
        "Archivo de configuración restaurado y verificado",
        0,
      );
      return {
        before: before.id,
        output: `Restaurado ${meta.file}. SHA-256 verificado. Copia previa: ${before.id}. Reinicia o recarga el servicio correspondiente si lo requiere.`,
        command: `Restauración SFTP de ${meta.file}`,
        exitCode: 0,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      };
    } finally {
      await call(client, "unlink", temporary).catch(() => {});
      client.end();
    }
  }
  async remove(id) {
    uuid(id);
    const meta = (await this.ops.load()).backups?.find((b) => b.id === id);
    if (!meta) throw new Error("La copia ya no existe.");
    await fs.unlink(path.join(this.root, `${id}.json`));
    await this.ops.update((s) => {
      s.backups = s.backups.filter((b) => b.id !== id);
    });
    await this.ops.audit(meta.profileId, "Copia de configuración eliminada");
  }
  async export(id) {
    const { meta, data } = await this.contents(id),
      selected = await this.ops.dialog.showSaveDialog(this.ops.window(), {
        title: "Exportar copia descifrada",
        defaultPath: path.posix
          .basename(meta.file)
          .replace(/[<>:"\\|?*]/g, "_"),
      });
    if (selected.canceled) return false;
    await atomicWriteFile(selected.filePath, data);
    await this.ops.audit(meta.profileId, "Copia exportada por el usuario");
    return true;
  }
  async servicePlan(sessionId, name, action) {
    const session = this.ops.session(sessionId),
      profile = await this.ops.profile(session.profileId);
    if (
      typeof name !== "string" ||
      !/^[a-zA-Z0-9_.@:-]{1,120}$/.test(name) ||
      !["list", "status", "start", "stop", "restart"].includes(action)
    )
      throw new Error("Nombre o acción de servicio no válidos.");
    let command;
    if (profile.platform === "linux")
      command =
        action === "list"
          ? "systemctl list-units --type=service --all --no-pager"
          : `systemctl --no-pager ${action} -- '${name}'`;
    else if (profile.platform === "windows")
      command = ps(
        action === "list"
          ? "Get-Service | Select-Object Name,Status,DisplayName | Format-Table -AutoSize"
          : action === "status"
            ? `Get-Service -Name '${name}' | Format-List Name,Status,DisplayName,StartType`
            : `$ErrorActionPreference='Stop';${{ start: "Start", stop: "Stop", restart: "Restart" }[action]}-Service -Name '${name}';Get-Service -Name '${name}' | Format-List Name,Status`,
      );
    else {
      if (
        ![
          "ssh",
          "telnet",
          "ftp",
          "www",
          "www-ssl",
          "api",
          "api-ssl",
          "winbox",
        ].includes(name)
      )
        throw new Error("Selecciona un servicio IP de RouterOS admitido.");
      if (action === "restart")
        throw new Error(
          "RouterOS permite habilitar o deshabilitar servicios IP; no hay reinicio genérico.",
        );
      command =
        action === "list" || action === "status"
          ? "/ip service print detail without-paging"
          : `/ip service set [find where name="${name}"] disabled=${action === "start" ? "no" : "yes"}`;
    }
    return {
      command,
      change: !["status", "list"].includes(action),
      title: `${action}: ${name}`,
      host: profile.host,
      username: profile.username,
    };
  }
  async logs(sessionId, source, name, lines = 100) {
    if (!Number.isInteger(lines) || lines < 1 || lines > 1000)
      throw new Error("Solicita de 1 a 1000 líneas.");
    const session = this.ops.session(sessionId),
      profile = await this.ops.profile(session.profileId);
    let command;
    if (profile.platform === "linux") {
      if (source === "file") {
        const file = this.ops.remotePath(name);
        command = `tail -n ${lines} -- '${file.replace(/'/g, "'\\''")}'`;
      } else if (source === "service") {
        if (!/^[a-zA-Z0-9_.@:-]{1,120}$/.test(name))
          throw new Error("Nombre de servicio no válido.");
        command = `journalctl --no-pager -n ${lines} -u '${name}'`;
      } else command = `journalctl --no-pager -n ${lines}`;
    } else if (profile.platform === "windows") {
      const log = source === "application" ? "Application" : "System";
      command = ps(
        `Get-WinEvent -LogName '${log}' -MaxEvents ${lines} | Select-Object TimeCreated,LevelDisplayName,ProviderName,Id,Message | Format-List`,
      );
    } else command = "/log print without-paging";
    return this.ops.execute(
      sessionId,
      command,
      "Consultar registros del equipo",
    );
  }
  async health(sessionId) {
    const session = this.ops.session(sessionId),
      profile = await this.ops.profile(session.profileId);
    let command;
    if (profile.platform === "windows")
      command = ps(
        '$o=Get-CimInstance Win32_OperatingSystem;$c=(Get-CimInstance Win32_Processor|Measure-Object -Property LoadPercentage -Average).Average;$d=(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"|ForEach-Object {if($_.Size -gt 0){100*(1-$_.FreeSpace/$_.Size)}}|Measure-Object -Maximum).Maximum;@{cpuPercent=$c;memoryPercent=100*(1-$o.FreePhysicalMemory/$o.TotalVisibleMemorySize);diskPercent=$d;uptime=([datetime]::Now-$o.LastBootUpTime).ToString()}|ConvertTo-Json -Compress',
      );
    else if (profile.platform === "routeros")
      command = "/system resource print";
    else
      command =
        "printf 'MEM ';free -m | awk '/^Mem:/{printf \"%.2f\\n\",100*($2-$7)/$2}';printf 'DISK ';df -P -x tmpfs -x devtmpfs | awk 'NR>1{gsub(/%/,\"\",$5);if($5>m)m=$5}END{print m+0}';printf 'UPTIME ';uptime -p;printf 'LOAD ';cat /proc/loadavg";
    if (profile.platform === "linux")
      command =
        'a=$(head -n1 /proc/stat); sleep 1; b=$(head -n1 /proc/stat); printf \'%s\\n%s\\n\' "$a" "$b" | awk \'NR==1{for(i=2;i<=9;i++)t1+=$i;idle1=$5+$6} NR==2{for(i=2;i<=9;i++)t2+=$i;if(t2>t1)printf "CPU %.2f\\n",100*(1-(($5+$6-idle1)/(t2-t1)))}\';' +
        command;
    const result = await this.ops.execute(
      sessionId,
      command,
      "Métricas de salud",
      false,
    );
    if (result.exitCode !== 0)
      throw new Error("No se pudieron recoger las métricas de salud.");
    let metrics = {};
    if (profile.platform === "windows") {
      try {
        metrics = JSON.parse(result.output);
      } catch {
        throw new Error("El equipo no devolvió métricas válidas.");
      }
    } else if (profile.platform === "linux") {
      metrics = {
        cpuPercent: Number(result.output.match(/CPU\s+([\d.]+)/)?.[1]),
        memoryPercent: Number(result.output.match(/MEM\s+([\d.]+)/)?.[1]),
        diskPercent: Number(result.output.match(/DISK\s+([\d.]+)/)?.[1]),
        uptime: result.output.match(/UPTIME\s+([^\n]+)/)?.[1],
        load: result.output.match(/LOAD\s+([^\n]+)/)?.[1],
      };
    } else {
      const num = (key) =>
          Number(result.output.match(new RegExp(`${key}:\\s*([\\d.]+)`))?.[1]),
        unit = (key) => {
          const m = result.output.match(
            new RegExp(`${key}:\\s*([\\d.]+)([KMGT]?)i?B`, "i"),
          );
          return m
            ? Number(m[1]) * 1024 ** ("KMGT".indexOf(m[2].toUpperCase()) + 1)
            : NaN;
        };
      metrics = {
        cpuPercent: num("cpu-load"),
        memoryPercent: 100 * (1 - unit("free-memory") / unit("total-memory")),
        diskPercent:
          100 * (1 - unit("free-hdd-space") / unit("total-hdd-space")),
        uptime: result.output.match(/uptime:\s*([^\n]+)/)?.[1],
      };
    }
    for (const key of ["cpuPercent", "memoryPercent", "diskPercent"])
      if (
        !Number.isFinite(metrics[key]) ||
        metrics[key] < 0 ||
        metrics[key] > 100
      )
        delete metrics[key];
    return {
      type: "metrics",
      profileId: profile.id,
      checkedAt: result.finishedAt,
      source: `SSH ${profile.platform}`,
      ...metrics,
    };
  }
}
module.exports = { Maintenance };

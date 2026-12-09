"use strict";
const net = require("node:net");
const dns = require("node:dns/promises");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { snmp } = require("./dependencies.cjs");
function ipv4(value) {
  if (typeof value !== "string" || net.isIP(value) !== 4)
    throw new Error("Introduce una dirección IPv4 válida.");
  return value.split(".").reduce((n, o) => n * 256 + Number(o), 0);
}
const ipString = (n) =>
  [24, 16, 8, 0].map((b) => Math.floor(n / 2 ** b) % 256).join(".");
function scope(cidr) {
  if (typeof cidr !== "string")
    throw new Error("Indica una red IPv4 /24 a /32.");
  const [ip, prefix, ...rest] = cidr.split("/"),
    bits = Number(prefix),
    address = ipv4(ip);
  if (rest.length || !/^\d+$/.test(prefix) || bits < 24 || bits > 32)
    throw new Error(
      "El descubrimiento admite de /24 a /32: hasta 256 direcciones.",
    );
  const size = 2 ** (32 - bits),
    network = Math.floor(address / size) * size;
  if (network < 2 ** 24 || network + size > 224 * 2 ** 24)
    throw new Error(
      "No se admiten direcciones sin especificar, multicast ni reservadas.",
    );
  const first = network + (bits < 31 ? 1 : 0),
    last = network + size - 1 - (bits < 31 ? 1 : 0);
  return {
    cidr: `${ipString(network)}/${bits}`,
    addresses: Array.from({ length: last - first + 1 }, (_, i) =>
      ipString(first + i),
    ),
  };
}
function aborted() {
  return new Error("Descubrimiento cancelado.");
}
function probe(ip, port, timeout, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const socket = net.createConnection({ host: ip, port });
    let done = false;
    const finish = (state) => {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", cancel);
      socket.destroy();
      resolve(state);
    };
    const cancel = () => finish(null);
    signal.addEventListener("abort", cancel, { once: true });
    socket.setTimeout(timeout, () => finish(null));
    socket.once("connect", () => finish("open"));
    socket.once("error", (error) =>
      finish(error.code === "ECONNREFUSED" ? "refused" : null),
    );
  });
}
async function neighbors() {
  if (process.platform !== "win32") return [];
  const script =
    "Get-NetNeighbor -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object IPAddress,LinkLayerAddress,State,InterfaceAlias | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    const child = spawn(
      path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    let output = "",
      done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      resolve(result);
    };
    const timer = setTimeout(() => finish([]), 10000);
    child.stdout.on("data", (data) => {
      output += data.toString("utf8");
      if (output.length > 1000000) finish([]);
    });
    child.once("error", () => finish([]));
    child.once("close", () => {
      try {
        const data = JSON.parse(output.replace(/^\uFEFF/, ""));
        finish(Array.isArray(data) ? data : data ? [data] : []);
      } catch {
        finish([]);
      }
    });
  });
}
class Discovery {
  constructor(emit = () => {}) {
    this.emit = emit;
    this.active = null;
  }
  cancel() {
    this.active?.abort();
  }
  async scan(input) {
    if (this.active) throw new Error("Ya hay una consulta de red en curso.");
    const range = scope(input?.cidr),
      ports = [...new Set(input.ports)];
    if (
      !Array.isArray(input.ports) ||
      !ports.length ||
      ports.length > 12 ||
      ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)
    )
      throw new Error("Selecciona de 1 a 12 puertos TCP válidos.");
    const timeout = input.timeoutMs ?? 900;
    if (!Number.isInteger(timeout) || timeout < 300 || timeout > 3000)
      throw new Error("El tiempo por puerto debe estar entre 300 y 3000 ms.");
    const active = new AbortController();
    this.active = active;
    const scanId = randomUUID(),
      startedAt = new Date().toISOString(),
      results = [];
    let cursor = 0,
      completed = 0;
    const job = async () => {
      while (cursor < range.addresses.length && !active.signal.aborted) {
        const ip = range.addresses[cursor++],
          observed = [];
        for (const p of ports) {
          if (active.signal.aborted) break;
          const state = await probe(ip, p, timeout, active.signal);
          if (state) observed.push({ port: p, state });
        }
        if (observed.length)
          results.push({
            id: randomUUID(),
            scanId,
            ip,
            ports: observed,
            observedAt: new Date().toISOString(),
            source:
              "Respuesta TCP; nombre DNS y MAC de caché local cuando están disponibles",
          });
        completed++;
        this.emit({
          type: "progress",
          completed,
          total: range.addresses.length,
          scanId,
        });
      }
    };
    try {
      await Promise.all(
        Array.from({ length: Math.min(16, range.addresses.length) }, job),
      );
      if (active.signal.aborted) throw aborted();
      const cache = await neighbors();
      let next = 0;
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          while (next < results.length) {
            const host = results[next++],
              entry = cache.find(
                (n) =>
                  n.IPAddress === host.ip &&
                  /^[a-f0-9]{2}([:-][a-f0-9]{2}){5}$/i.test(
                    n.LinkLayerAddress,
                  ) &&
                  !/^(00[:-]){5}00$/.test(n.LinkLayerAddress),
              );
            if (entry) {
              host.mac = entry.LinkLayerAddress.replace(
                /-/g,
                ":",
              ).toUpperCase();
              host.interface = String(entry.InterfaceAlias || "").slice(0, 200);
            }
            if (active.signal.aborted) break;
            const names = await Promise.race([
              dns.reverse(host.ip).catch(() => []),
              new Promise((resolve) => setTimeout(() => resolve([]), 1200)),
            ]);
            if (names[0]) host.hostname = names[0].slice(0, 253);
          }
        }),
      );
      if (active.signal.aborted) throw aborted();
      return {
        scan: {
          id: scanId,
          cidr: range.cidr,
          ports,
          startedAt,
          finishedAt: new Date().toISOString(),
          addresses: range.addresses.length,
          responding: results.length,
        },
        hosts: results.sort((a, b) => ipv4(a.ip) - ipv4(b.ip)),
      };
    } finally {
      if (this.active === active) this.active = null;
    }
  }
  async snmp(input) {
    if (this.active) throw new Error("Ya hay una consulta de red en curso.");
    ipv4(input?.host);
    const targetPort = input.port ?? 161;
    if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535)
      throw new Error("Puerto SNMP no válido.");
    const secret = (value, min = 1) => {
      if (typeof value !== "string" || value.length < min || value.length > 256)
        throw new Error("Revisa las credenciales SNMP.");
      return value;
    };
    const options = {
      port: targetPort,
      retries: 0,
      timeout: 1800,
      transport: "udp4",
      context:
        typeof input.context === "string" ? input.context.slice(0, 128) : "",
    };
    let session;
    if (input.version === "3") {
      const authProtocol =
        input.authProtocol === "sha"
          ? snmp.AuthProtocols.sha
          : snmp.AuthProtocols.sha256;
      session = snmp.createV3Session(
        input.host,
        {
          name: secret(input.username),
          level: snmp.SecurityLevel.authPriv,
          authProtocol,
          authKey: secret(input.authPassword, 8),
          privProtocol: snmp.PrivProtocols.aes,
          privKey: secret(input.privPassword, 8),
        },
        options,
      );
    } else if (input.version === "2c")
      session = snmp.createSession(input.host, secret(input.community), {
        ...options,
        version: snmp.Version2c,
      });
    else throw new Error("Selecciona SNMPv2c o SNMPv3 authPriv.");
    const active = new AbortController();
    this.active = active;
    const timer = setTimeout(() => active.abort(), 40000),
      notes = [];
    session.on("error", () => active.abort());
    const request = (work) =>
      new Promise((resolve, reject) => {
        if (active.signal.aborted) return reject(aborted());
        let done = false;
        const finish = (error, result) => {
          if (done) return;
          done = true;
          active.signal.removeEventListener("abort", cancel);
          error ? reject(error) : resolve(result);
        };
        const cancel = () => finish(aborted());
        active.signal.addEventListener("abort", cancel, { once: true });
        try {
          work(finish);
        } catch (error) {
          finish(error);
        }
      });
    const value = (v) =>
      Buffer.isBuffer(v)
        ? /^[\x20-\x7e\r\n\t]*$/.test(v.toString("utf8"))
          ? v.toString("utf8").trim().slice(0, 2000)
          : v.toString("hex").slice(0, 1000)
        : v;
    const walk = async (oid, label, raw = false) => {
      const rows = new Map();
      try {
        await request((done) =>
          session.subtree(
            oid,
            20,
            (bindings) => {
              for (const b of bindings) {
                if (snmp.isVarbindError(b)) continue;
                rows.set(
                  b.oid.slice(oid.length + 1),
                  raw ? b.value : value(b.value),
                );
                if (rows.size >= 256) {
                  notes.push(`${label}: límite de 256 filas`);
                  return true;
                }
              }
              return false;
            },
            done,
          ),
        );
      } catch {
        notes.push(`${label}: no disponible, sin permiso o sin respuesta`);
      }
      return rows;
    };
    try {
      let system = [];
      try {
        system = await request((done) =>
          session.get(["1.3.6.1.2.1.1.5.0", "1.3.6.1.2.1.1.1.0"], done),
        );
      } catch {
        throw new Error(
          "No se recibió respuesta SNMP autenticada. Revisa acceso, versión y credenciales.",
        );
      }
      const sysName =
          system[0] && !snmp.isVarbindError(system[0])
            ? String(value(system[0].value)).slice(0, 200)
            : "",
        sysDescr =
          system[1] && !snmp.isVarbindError(system[1])
            ? String(value(system[1].value)).slice(0, 2000)
            : "";
      const names = await walk("1.3.6.1.2.1.31.1.1.1.1", "Nombres de interfaz"),
        descriptions = await walk("1.3.6.1.2.1.2.2.1.2", "Descripciones"),
        status = await walk("1.3.6.1.2.1.2.2.1.8", "Estado de interfaz"),
        speed = await walk("1.3.6.1.2.1.31.1.1.1.15", "Velocidad"),
        bridge = await walk(
          "1.3.6.1.2.1.17.1.4.1.2",
          "Índice de puerto de bridge",
        );
      const interfaces = [...new Set([...names.keys(), ...descriptions.keys()])]
        .slice(0, 256)
        .map((id) => ({
          index: Number(id),
          name: String(names.get(id) || descriptions.get(id) || id).slice(
            0,
            200,
          ),
          status: Number(status.get(id)) || 0,
          speedMbps: Number(speed.get(id)) || 0,
        }));
      const vlanNames = await walk(
          "1.3.6.1.2.1.17.7.1.4.3.1.1",
          "Nombres VLAN",
        ),
        egress = await walk("1.3.6.1.2.1.17.7.1.4.2.1.4", "Puertos VLAN", true),
        untagged = await walk(
          "1.3.6.1.2.1.17.7.1.4.2.1.5",
          "Puertos sin etiqueta",
          true,
        );
      const bitmap = (buffer) => {
        if (!Buffer.isBuffer(buffer)) return [];
        const ports = [];
        for (let i = 0; i < Math.min(buffer.length, 512); i++)
          for (let bit = 0; bit < 8; bit++)
            if (buffer[i] & (128 >> bit)) {
              const bridgePort = i * 8 + bit + 1;
              ports.push(Number(bridge.get(String(bridgePort))) || bridgePort);
            }
        return ports;
      };
      const vlans = [
        ...new Set([
          ...vlanNames.keys(),
          ...[...egress.keys()].map((k) => k.split(".").at(-1)),
        ]),
      ]
        .slice(0, 256)
        .map((id) => {
          const key = [...egress.keys()]
            .filter((k) => k.split(".").at(-1) === id)
            .sort(
              (a, b) => Number(b.split(".")[0]) - Number(a.split(".")[0]),
            )[0];
          return {
            id: Number(id),
            name: String(vlanNames.get(id) || `VLAN ${id}`).slice(0, 200),
            ports: bitmap(egress.get(key)),
            untagged: bitmap(untagged.get(key)),
          };
        });
      const localPorts = await walk(
          "1.0.8802.1.1.2.1.3.7.1.3",
          "Puertos LLDP locales",
        ),
        remoteNames = await walk("1.0.8802.1.1.2.1.4.1.1.9", "Vecinos LLDP"),
        remotePorts = await walk(
          "1.0.8802.1.1.2.1.4.1.1.7",
          "Puertos LLDP remotos",
        );
      const peers = [...remoteNames].map(([key, name]) => ({
        protocol: "LLDP",
        localPort: String(
          localPorts.get(key.split(".").at(-2)) || key.split(".").at(-2),
        ).slice(0, 200),
        remoteName: String(name).slice(0, 200),
        remotePort: String(remotePorts.get(key) || "").slice(0, 200),
      }));
      const cdpNames = await walk(
          "1.3.6.1.4.1.9.9.23.1.2.1.1.6",
          "Vecinos CDP",
        ),
        cdpPorts = await walk("1.3.6.1.4.1.9.9.23.1.2.1.1.7", "Puertos CDP");
      for (const [key, name] of cdpNames)
        peers.push({
          protocol: "CDP",
          localPort: String(
            names.get(key.split(".")[0]) || key.split(".")[0],
          ).slice(0, 200),
          remoteName: String(name).slice(0, 200),
          remotePort: String(cdpPorts.get(key) || "").slice(0, 200),
        });
      if (active.signal.aborted)
        notes.push(
          "Consulta recortada por cancelación o límite de 40 segundos.",
        );
      return {
        sysName,
        sysDescr,
        interfaces,
        vlans,
        neighbors: peers.slice(0, 512),
        notes,
        observedAt: new Date().toISOString(),
        source: `SNMP${input.version} · IF-MIB / Q-BRIDGE-MIB / LLDP-MIB / CISCO-CDP-MIB`,
      };
    } finally {
      clearTimeout(timer);
      session.close();
      if (this.active === active) this.active = null;
    }
  }
}
module.exports = { Discovery, scope };

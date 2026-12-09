import { useEffect, useRef, useState } from "react";
import type { Plan } from "../domain/types";
import type { ObservedHost, SNMPCredentials } from "../domain/network";
import { validatePlan } from "../domain/schema";
import "./catalogue.css";
export default function DiscoveryPanel({
  plan,
  onChange,
  onError,
  onOpenConnection,
}: {
  plan: Plan;
  onChange: (plan: Plan, label?: string) => void;
  onError: (message: string) => void;
  onOpenConnection: (id: string) => void;
}) {
  const network = window.retech?.network,
    [cidr, setCidr] = useState(plan.brief.baseNetwork.replace(/\/\d+$/, "/24")),
    [ports, setPorts] = useState("22, 80, 443, 445, 3389"),
    [timeout, setTimeoutMs] = useState(900),
    [busy, setBusy] = useState(""),
    [progress, setProgress] = useState(""),
    [selected, setSelected] = useState(""),
    [knownIP, setKnownIP] = useState(""),
    [username, setUsername] = useState(""),
    [platform, setPlatform] = useState<"linux" | "windows" | "routeros">(
      "linux",
    );
  const [credentials, setCredentials] = useState<Omit<SNMPCredentials, "host">>(
    {
      version: "3",
      port: 161,
      community: "",
      username: "",
      authProtocol: "sha256",
      authPassword: "",
      privPassword: "",
      context: "",
    },
  );
  const alive = useRef(true),
    latest = useRef(plan);
  latest.current = plan;
  useEffect(() => {
    alive.current = true;
    const stop = network?.onProgress((e) =>
      setProgress(`${e.completed} / ${e.total} direcciones revisadas`),
    );
    return () => {
      alive.current = false;
      stop?.();
      void network?.cancel();
    };
  }, [network, plan.id]);
  const inventory = plan.observedNetwork || { scans: [], hosts: [] },
    host = inventory.hosts.find((h) => h.id === selected) || inventory.hosts[0];
  function apply(next: Plan, label: string) {
    onChange(validatePlan(next), label);
  }
  async function run(name: string, work: () => Promise<void>) {
    setBusy(name);
    try {
      await work();
    } catch (e) {
      if (alive.current) onError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setBusy("");
    }
  }
  async function scan() {
    if (!network)
      throw new Error(
        "El descubrimiento requiere la aplicación de escritorio.",
      );
    const result = await network.scan({
      cidr,
      ports: ports
        .split(/[,;\s]+/)
        .filter(Boolean)
        .map(Number),
      timeoutMs: timeout,
    });
    if (!alive.current) return;
    const current = latest.current,
      old = current.observedNetwork || { scans: [], hosts: [] },
      scans = [result.scan, ...old.scans].slice(0, 100),
      ids = new Set(scans.map((s) => s.id));
    const hosts: ObservedHost[] = [
      ...result.hosts.map((h) => {
        const previous = old.hosts.find((p) => p.ip === h.ip);
        return {
          ...previous,
          ...h,
          id: previous?.id || h.id,
          deviceId: previous?.deviceId,
          snmp: previous?.snmp,
        };
      }),
      ...old.hosts.filter((h) => !result.hosts.some((n) => n.ip === h.ip)),
    ]
      .filter((h) => ids.has(h.scanId))
      .slice(0, 1024);
    apply(
      { ...current, observedNetwork: { scans, hosts } },
      "Guardar descubrimiento real de red",
    );
    setProgress(
      `${result.hosts.length} direcciones respondieron de ${result.scan.addresses}. La ausencia de respuesta no demuestra que un equipo esté apagado.`,
    );
  }
  function updateHost(target: ObservedHost) {
    const p = latest.current;
    apply(
      {
        ...p,
        observedNetwork: {
          scans: p.observedNetwork!.scans,
          hosts: p.observedNetwork!.hosts.map((h) =>
            h.id === target.id ? target : h,
          ),
        },
      },
      "Actualizar asociación del inventario real",
    );
  }
  function addKnown() {
    const p = latest.current,
      current = p.observedNetwork || { scans: [], hosts: [] };
    if (current.hosts.some((h) => h.ip === knownIP)) {
      setSelected(current.hosts.find((h) => h.ip === knownIP)!.id);
      return;
    }
    const now = new Date().toISOString(),
      scanId = crypto.randomUUID(),
      id = crypto.randomUUID();
    apply(
      {
        ...p,
        observedNetwork: {
          scans: [
            {
              id: scanId,
              cidr: `${knownIP}/32`,
              ports: [],
              startedAt: now,
              finishedAt: now,
              addresses: 1,
              responding: 0,
            },
            ...current.scans,
          ],
          hosts: [
            {
              id,
              scanId,
              ip: knownIP,
              ports: [],
              observedAt: now,
              source:
                "Dirección conocida introducida por el usuario; sin comprobar todavía",
            },
            ...current.hosts,
          ],
        },
      },
      "Añadir dirección conocida",
    );
    setSelected(id);
  }
  return (
    <details className="catalogue-panel">
      <summary>
        Red existente · {inventory.hosts.length} direcciones registradas
      </summary>
      <h3>Descubre y vincula la infraestructura.</h3>
      <p>
        Elige el rango y los puertos antes de explorar. Se consultan hasta 256
        direcciones y 12 puertos TCP; DNS inverso y caché de vecinos aportan
        nombre y MAC cuando están disponibles. Los equipos dibujados y los
        observados se mantienen identificados por su procedencia y fecha.
      </p>
      <div className="catalogue-grid">
        <label>
          Rango IPv4 (/24 a /32)
          <input
            value={cidr}
            maxLength={32}
            onChange={(e) => setCidr(e.target.value)}
          />
        </label>
        <label>
          Puertos TCP
          <input
            value={ports}
            maxLength={100}
            onChange={(e) => setPorts(e.target.value)}
          />
        </label>
        <label>
          Espera por puerto (ms)
          <input
            type="number"
            min="300"
            max="3000"
            value={timeout}
            onChange={(e) => setTimeoutMs(Number(e.target.value))}
          />
        </label>
      </div>
      <button
        className="button primary"
        disabled={!network || !!busy}
        onClick={() => void run("scan", scan)}
      >
        Explorar este rango
      </button>
      {busy && (
        <button
          className="button secondary"
          onClick={() => void network?.cancel()}
        >
          Cancelar consulta
        </button>
      )}
      <p role="status">{progress}</p>
      <div className="catalogue-grid">
        <label>
          IP conocida
          <input
            value={knownIP}
            maxLength={15}
            onChange={(e) => setKnownIP(e.target.value)}
          />
        </label>
        <button
          className="button secondary"
          disabled={!!busy || !knownIP}
          onClick={() => {
            try {
              addKnown();
            } catch (e) {
              onError(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          Añadir IP conocida
        </button>
      </div>
      <label>
        Dirección observada
        <select
          disabled={!!busy}
          value={host?.id || ""}
          onChange={(e) => setSelected(e.target.value)}
        >
          {inventory.hosts.map((h) => (
            <option key={h.id} value={h.id}>
              {h.ip} · {h.snmp?.sysName || h.hostname || "Sin nombre"} ·{" "}
              {h.mac || "MAC no disponible"}
            </option>
          ))}
        </select>
      </label>
      {host && (
        <>
          <div className="catalogue-spec">
            <b>
              {host.ip} · {host.snmp?.sysName || host.hostname || "Sin nombre"}
            </b>
            <p>
              {host.source} ·{" "}
              {new Date(host.observedAt).toLocaleString("es-ES")}
            </p>
            <span>
              MAC:{" "}
              {host.mac ||
                "No disponible fuera del segmento local o sin entrada de caché"}
            </span>
            <p>
              {host.ports
                .map(
                  (p) =>
                    `${p.port}: ${p.state === "open" ? "abierto" : "respuesta de rechazo"}`,
                )
                .join(" · ") || "Sin observación TCP"}
            </p>
            <label>
              Asociar con un equipo del edificio
              <select
                disabled={!!busy}
                value={host.deviceId || ""}
                onChange={(e) =>
                  updateHost({ ...host, deviceId: e.target.value || undefined })
                }
              >
                <option value="">Sin asociación</option>
                {plan.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} · planta {d.floor + 1} · IP prevista {d.ip || "—"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary>Leer interfaces, VLAN y vecinos por SNMP</summary>
            <p>
              Consultas de lectura IF-MIB, Q-BRIDGE-MIB, LLDP y CDP. Requiere
              SNMP habilitado y acceso permitido en el equipo. Las credenciales
              se usan para esta consulta y se retiran del formulario al
              terminar. SNMPv2c transmite la comunidad sin cifrar; SNMPv3 usa
              autenticación y AES.
            </p>
            <div className="catalogue-grid">
              <label>
                Versión
                <select
                  value={credentials.version}
                  onChange={(e) =>
                    setCredentials({
                      ...credentials,
                      version: e.target.value as "3" | "2c",
                    })
                  }
                >
                  <option value="3">SNMPv3 authPriv</option>
                  <option value="2c">SNMPv2c</option>
                </select>
              </label>
              <label>
                Puerto UDP
                <input
                  type="number"
                  value={credentials.port}
                  onChange={(e) =>
                    setCredentials({
                      ...credentials,
                      port: Number(e.target.value),
                    })
                  }
                />
              </label>
              {credentials.version === "2c" ? (
                <label>
                  Comunidad de lectura
                  <input
                    type="password"
                    autoComplete="off"
                    value={credentials.community}
                    onChange={(e) =>
                      setCredentials({
                        ...credentials,
                        community: e.target.value,
                      })
                    }
                  />
                </label>
              ) : (
                <>
                  <label>
                    Usuario SNMPv3
                    <input
                      value={credentials.username}
                      onChange={(e) =>
                        setCredentials({
                          ...credentials,
                          username: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Autenticación
                    <select
                      value={credentials.authProtocol}
                      onChange={(e) =>
                        setCredentials({
                          ...credentials,
                          authProtocol: e.target.value as "sha" | "sha256",
                        })
                      }
                    >
                      <option value="sha256">SHA-256</option>
                      <option value="sha">SHA-1</option>
                    </select>
                  </label>
                  <label>
                    Clave de autenticación
                    <input
                      type="password"
                      autoComplete="off"
                      value={credentials.authPassword}
                      onChange={(e) =>
                        setCredentials({
                          ...credentials,
                          authPassword: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Clave de privacidad AES
                    <input
                      type="password"
                      autoComplete="off"
                      value={credentials.privPassword}
                      onChange={(e) =>
                        setCredentials({
                          ...credentials,
                          privPassword: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Contexto
                    <input
                      value={credentials.context}
                      onChange={(e) =>
                        setCredentials({
                          ...credentials,
                          context: e.target.value,
                        })
                      }
                    />
                  </label>
                </>
              )}
            </div>
            <button
              className="button secondary"
              disabled={!network || !!busy}
              onClick={() =>
                void run("snmp", async () => {
                  try {
                    const target = host,
                      value = await network!.snmp({
                        ...credentials,
                        host: target.ip,
                      });
                    if (alive.current) updateHost({ ...target, snmp: value });
                  } finally {
                    setCredentials((previous) => ({
                      ...previous,
                      community: "",
                      authPassword: "",
                      privPassword: "",
                    }));
                  }
                })
              }
            >
              Consultar este equipo por SNMP
            </button>
          </details>
          {host.snmp && (
            <div className="catalogue-spec">
              <b>{host.snmp.sysName || "Equipo SNMP"}</b>
              <p>{host.snmp.sysDescr}</p>
              <small>
                {host.snmp.source} ·{" "}
                {new Date(host.snmp.observedAt).toLocaleString("es-ES")}
              </small>
              <details>
                <summary>Interfaces · {host.snmp.interfaces.length}</summary>
                <ul>
                  {host.snmp.interfaces.map((p) => (
                    <li key={p.index}>
                      {p.index} · {p.name} ·{" "}
                      {p.status === 1
                        ? "activo"
                        : p.status === 2
                          ? "inactivo"
                          : `estado ${p.status}`}{" "}
                      · {p.speedMbps} Mb/s
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary>VLAN · {host.snmp.vlans.length}</summary>
                <ul>
                  {host.snmp.vlans.map((v) => (
                    <li key={v.id}>
                      {v.id} · {v.name} · puertos {v.ports.join(", ")} · sin
                      etiqueta {v.untagged.join(", ")}
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary>Vecinos · {host.snmp.neighbors.length}</summary>
                <ul>
                  {host.snmp.neighbors.map((n, i) => (
                    <li key={i}>
                      {n.protocol} · puerto local {n.localPort} → {n.remoteName}{" "}
                      / {n.remotePort}
                    </li>
                  ))}
                </ul>
              </details>
              {host.snmp.notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
            </div>
          )}
          <div className="catalogue-grid">
            <label>
              Usuario de mantenimiento
              <input
                value={username}
                maxLength={150}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label>
              Plataforma elegida
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as typeof platform)}
              >
                <option value="linux">Linux</option>
                <option value="windows">Windows</option>
                <option value="routeros">RouterOS</option>
              </select>
            </label>
          </div>
          <button
            className="button secondary"
            disabled={!!busy || !username}
            onClick={() =>
              void run("connection", async () => {
                const value = await window.retech!.remote.save({
                  projectId: plan.id,
                  deviceId: host.deviceId,
                  label: host.snmp?.sysName || host.hostname || host.ip,
                  host: host.ip,
                  port: 22,
                  rdpPort: 3389,
                  username,
                  auth: "password",
                  keyPath: "",
                  platform,
                  remember: false,
                });
                onOpenConnection(value.id);
              })
            }
          >
            Crear conexión y abrir mantenimiento
          </button>
          <button
            className="button secondary"
            disabled={!!busy}
            onClick={() => {
              if (
                confirm(
                  "¿Quitar esta observación del proyecto? El equipo y la conexión guardada se conservan.",
                )
              )
                apply(
                  {
                    ...plan,
                    observedNetwork: {
                      ...inventory,
                      hosts: inventory.hosts.filter((h) => h.id !== host.id),
                    },
                  },
                  "Eliminar observación de red",
                );
            }}
          >
            Quitar observación
          </button>
        </>
      )}
    </details>
  );
}

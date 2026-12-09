import { describe, expect, it } from "vitest";
import {
  createLocalDesign,
  createPlan,
  allocateSubnets,
} from "../src/domain/planner";
import { sampleBrief } from "../src/domain/sample";
import {
  ipv4,
  validateBrief,
  validateDesign,
  validatePlan,
} from "../src/domain/schema";
import { buildExportFiles, csvCell, switchPorts } from "../src/domain/export";
import type { Brief } from "../src/domain/types";
import { estimatedLinkLength, linkPath } from "../src/domain/routes";

const clone = (): Brief => structuredClone(sampleBrief);
const make = () => {
  const b = clone();
  return createPlan(b, createLocalDesign(b), "local");
};

describe("direcciones e inventario", () => {
  it("reserva gateway, crecimiento y redes de infraestructura sin solapamientos", () => {
    const p = make();
    expect(p.subnets).toHaveLength(sampleBrief.departments.length + 2);
    const sorted = [...p.subnets].sort(
      (a, b) => ipv4(a.networkAddress) - ipv4(b.networkAddress),
    );
    sorted.forEach((s, i) => {
      if (i)
        expect(ipv4(s.networkAddress)).toBeGreaterThan(
          ipv4(sorted[i - 1].broadcastAddress),
        );
      expect(s.gateway).toBe(s.firstUsableIp);
      expect(s.usableHosts).toBeGreaterThanOrEqual(s.hosts + 1);
    });
    for (const dep of p.brief.departments) {
      const s = p.subnets.find((s) => s.department === dep.name)!;
      expect(s.hosts).toBe(Math.ceil(dep.hosts * 1.25));
      expect(
        p.devices.filter((d) => d.type === "computer" && d.vlan === s.vlan),
      ).toHaveLength(dep.hosts);
    }
    const ips = p.devices.filter((d) => d.ip).map((d) => d.ip);
    expect(new Set(ips).size).toBe(ips.length);
    p.devices
      .filter((d) => d.ip)
      .forEach((d) => {
        const s = p.subnets.find((s) => s.vlan === d.vlan)!;
        expect(ipv4(d.ip!)).toBeGreaterThanOrEqual(ipv4(s.firstUsableIp));
        expect(ipv4(d.ip!)).toBeLessThanOrEqual(ipv4(s.lastUsableIp));
      });
  });
  it("rechaza capacidad insuficiente en lugar de generar IP falsas", () => {
    const b = clone();
    b.baseNetwork = "192.168.10.0/28";
    expect(() => allocateSubnets(b, 15)).toThrow(/espacio/);
  });
  it("cada equipo activo está conectado, los enlaces tienen extremos reales y los puertos no se repiten", () => {
    const p = make();
    const ids = new Set(p.devices.map((d) => d.id));
    for (const d of p.devices.filter((d) => d.type !== "rack"))
      expect(p.links.some((l) => l.from === d.id || l.to === d.id)).toBe(true);
    p.links.forEach((l) => {
      expect(ids.has(l.from) && ids.has(l.to)).toBe(true);
      expect(l.from).not.toBe(l.to);
      expect(l.length).toBeGreaterThan(0);
    });
    p.devices
      .filter((d) => d.type === "switch")
      .forEach((s) => {
        const ports = switchPorts(p, s);
        expect(new Set(ports.map((x) => x.port)).size).toBe(ports.length);
        expect(
          ports.filter((x) => x.link.layer === "access").length,
        ).toBeLessThanOrEqual(24);
      });
    p.devices.forEach((d) => {
      const r = p.design.rooms.find((r) => r.id === d.roomId)!;
      expect(d.x).toBeGreaterThanOrEqual(r.x);
      expect(d.z).toBeGreaterThanOrEqual(r.z);
      expect(d.x).toBeLessThan(r.x + r.width);
      expect(d.z).toBeLessThan(r.z + r.depth);
    });
  });
  it("centra las mesas y sillas sin atravesar muros, y actualiza las longitudes de cable", () => {
    const p = make();
    for (const dep of p.brief.departments) {
      const room = p.design.rooms.find((r) => r.department === dep.name)!;
      const pcs = p.devices.filter(
        (d) => d.type === "computer" && d.roomId === room.id,
      );
      const minX = Math.min(...pcs.map((d) => d.x - 0.625)),
        maxX = Math.max(...pcs.map((d) => d.x + 0.625));
      const minZ = Math.min(...pcs.map((d) => d.z - 0.36)),
        maxZ = Math.max(...pcs.map((d) => d.z + 0.9));
      expect((minX + maxX) / 2).toBeCloseTo(room.x + room.width / 2, 8);
      expect((minZ + maxZ) / 2).toBeCloseTo(room.z + room.depth / 2, 8);
      expect(minX).toBeGreaterThan(room.x + 0.1);
      expect(maxX).toBeLessThan(room.x + room.width - 0.1);
      expect(minZ).toBeGreaterThan(room.z + 0.1);
      expect(maxZ).toBeLessThan(room.z + room.depth - 0.1);
    }
    p.links.forEach((l) => {
      const a = p.devices.find((d) => d.id === l.from)!,
        b = p.devices.find((d) => d.id === l.to)!;
      const points = linkPath(a, b);
      const distance = points
        .slice(1)
        .reduce(
          (sum, v, i) =>
            sum +
            v.reduce((n, axis, j) => n + Math.abs(axis - points[i][j]), 0),
          0,
        );
      expect(l.length).toBe(Math.ceil((distance + 3) * 1.15));
      expect(l.length).toBe(estimatedLinkLength(a, b));
      expect(points[0][0]).toBe(a.x);
      expect(points[0][2]).toBe(a.z);
      expect(points.at(-1)![0]).toBe(b.x);
      expect(points.at(-1)![2]).toBe(b.z);
      if (a.floor !== b.floor)
        expect(points.some((v) => v[0] === 0.6 && v[2] === 0.6)).toBe(true);
    });
  });
  it("respeta doble core y Wi-Fi/alimentación", () => {
    const b = clone();
    b.redundancy = true;
    b.poe = false;
    const p = createPlan(b, createLocalDesign(b), "ai");
    expect(p.devices.some((d) => d.id === "core-02")).toBe(true);
    p.devices
      .filter((d) => d.id.startsWith("sw-"))
      .forEach((sw) =>
        expect(
          p.links.filter((l) => l.to === sw.id && l.layer === "backbone"),
        ).toHaveLength(2),
      );
    expect(p.warnings.some((w) => w.includes("inyectores"))).toBe(true);
    expect(p.warnings.some((w) => w.includes("puntos únicos"))).toBe(true);
    b.wifi = false;
    expect(
      createPlan(b, createLocalDesign(b), "local").devices.filter(
        (d) => d.type === "ap",
      ),
    ).toHaveLength(0);
  });
  it("respeta servidores y AP configurables, sin asignar equipos ni reglas SMB al pedir cero servidores", () => {
    const b = clone();
    b.serverCount = 0;
    b.kind = "house";
    b.floors = 1;
    b.width = 12;
    b.depth = 12;
    b.departments = [{ name: "Familia", hosts: 4, floor: 0 }];
    const p = createPlan(b, createLocalDesign(b), "local");
    expect(p.devices.filter((d) => d.type === "server")).toHaveLength(0);
    expect(
      p.design.rooms.some((r) => r.name === "Cuarto de comunicaciones"),
    ).toBe(true);
    const files = buildExportFiles(p);
    expect(
      files.find((f) => f.path === "config/router-routeros7.rsc")!.content,
    ).not.toContain("Archivos SMB3");
    expect(files.find((f) => f.path === "INSTALACION.md")!.content).toContain(
      "no se instala ningún servidor",
    );
    b.serverCount = 12;
    b.width = 40;
    b.depth = 30;
    b.accessPointsPerFloor = 4;
    const expanded = createPlan(b, createLocalDesign(b), "local");
    expect(expanded.devices.filter((d) => d.type === "server")).toHaveLength(
      12,
    );
    expect(expanded.devices.filter((d) => d.type === "ap")).toHaveLength(4);
    expect(expanded.devices.find((d) => d.id === "server-3")!.label).toBe(
      "Servidor 3",
    );
  });
});

describe("geometría y entrada no confiable", () => {
  it("rechaza departamentos duplicados, plantas inexistentes, redes públicas y más de 200 puestos", () => {
    let b = clone();
    b.departments[1].name = b.departments[0].name;
    expect(() => validateBrief(b)).toThrow(/únicos/);
    b = clone();
    b.departments[0].floor = 5;
    expect(() => validateBrief(b)).toThrow(/inexistente/);
    b = clone();
    b.baseNetwork = "8.8.8.0/24";
    expect(() => validateBrief(b)).toThrow(/privada/);
    b = clone();
    b.departments[0].hosts = 200;
    expect(() => validateBrief(b)).toThrow(/200/);
  });
  it("rechaza salas superpuestas, externas, incompletas o sin aforo suficiente", () => {
    const b = clone();
    let d = createLocalDesign(b);
    d.rooms[1].x = d.rooms[0].x;
    d.rooms[1].z = d.rooms[0].z;
    expect(() => validateDesign(d, b)).toThrow(/solapan/);
    d = createLocalDesign(b);
    d.rooms[0].width = 100;
    expect(() => validateDesign(d, b)).toThrow(/fuera/);
    d = createLocalDesign(b);
    d.rooms = d.rooms.filter((r) => !r.department);
    expect(() => validateDesign(d, b)).toThrow(/exactamente/);
    d = createLocalDesign(b);
    const r = d.rooms.find((r) => r.department === b.departments[0].name)!;
    r.width = 2.5;
    expect(() => validateDesign(d, b)).toThrow(/pequeña/);
  });
  it("soporta una casa pequeña y un edificio de seis plantas", () => {
    const b = clone();
    b.kind = "house";
    b.width = 12;
    b.depth = 12;
    b.floors = 1;
    b.departments = [{ name: "Familia", hosts: 4, floor: 0 }];
    const p = createPlan(b, createLocalDesign(b), "local");
    expect(p.devices.filter((d) => d.type === "computer")).toHaveLength(4);
    b.width = 40;
    b.depth = 30;
    b.floors = 6;
    b.departments = Array.from({ length: 6 }, (_, i) => ({
      name: `Planta ${i}`,
      hosts: 10,
      floor: i,
    }));
    expect(
      createPlan(b, createLocalDesign(b), "local").devices.filter(
        (d) => d.type === "rack",
      ),
    ).toHaveLength(6);
  });
  it("admite 200 puestos tanto en una planta amplia como repartidos en seis, con IP únicas", () => {
    const b = clone();
    b.kind = "house";
    b.width = 80;
    b.depth = 60;
    b.floors = 1;
    b.baseNetwork = "10.24.0.0/22";
    b.departments = [{ name: "Zona de trabajo", hosts: 200, floor: 0 }];
    for (const floors of [1, 6]) {
      if (floors === 6) {
        b.floors = 6;
        b.width = 40;
        b.depth = 30;
        b.serverCount = 4;
        b.accessPointsPerFloor = 3;
        b.departments = Array.from({ length: 6 }, (_, i) => ({
          name: `Departamento ${i + 1}`,
          hosts: i < 2 ? 34 : 33,
          floor: i,
        }));
      }
      const p = createPlan(b, createLocalDesign(b), "local");
      expect(p.devices.filter((d) => d.type === "computer")).toHaveLength(200);
      const ips = p.devices.filter((d) => d.ip).map((d) => d.ip!);
      expect(new Set(ips).size).toBe(ips.length);
      p.devices
        .filter((d) => d.type === "computer")
        .forEach((d) => {
          const r = p.design.rooms.find((r) => r.id === d.roomId)!;
          expect(d.x - 0.625).toBeGreaterThan(r.x);
          expect(d.x + 0.625).toBeLessThan(r.x + r.width);
          expect(d.z - 0.36).toBeGreaterThan(r.z);
          expect(d.z + 0.9).toBeLessThan(r.z + r.depth);
        });
      p.devices
        .filter((d) => d.type === "switch" && d.id.startsWith("sw-"))
        .forEach((sw) =>
          expect(
            p.links.filter((l) => l.from === sw.id && l.layer === "access")
              .length,
          ).toBeLessThanOrEqual(24),
        );
      if (floors === 6) {
        expect(p.devices.filter((d) => d.type === "ap")).toHaveLength(18);
        expect(p.devices.filter((d) => d.type === "server")).toHaveLength(4);
        p.devices
          .filter((d) => d.type === "ap")
          .forEach((ap) =>
            p.devices
              .filter(
                (d) =>
                  d.floor === ap.floor &&
                  d.id !== ap.id &&
                  d.roomId === ap.roomId,
              )
              .forEach((d) =>
                expect(Math.hypot(d.x - ap.x, d.z - ap.z)).toBeGreaterThan(0.8),
              ),
          );
      }
    }
  });
  it("al importar reconstruye las IP/enlaces y descarta atributos desconocidos", () => {
    const original = make();
    const tainted = JSON.parse(JSON.stringify(original));
    tainted.devices = [{ ip: "8.8.8.8", evil: "x" }];
    tainted.links = [];
    tainted.apiKey = "secret";
    const restored = validatePlan(tainted);
    expect(restored.devices).toEqual(original.devices);
    expect(restored.links).toEqual(original.links);
    expect("apiKey" in restored).toBe(false);
    expect(restored.id).toBe(original.id);
  });
  it("importa proyectos v1 anteriores usando dos servidores y un AP por planta", () => {
    const previous = JSON.parse(JSON.stringify(make()));
    delete previous.brief.serverCount;
    delete previous.brief.accessPointsPerFloor;
    const restored = validatePlan(previous);
    expect(restored.brief.serverCount).toBe(2);
    expect(restored.brief.accessPointsPerFloor).toBe(1);
    expect(restored.devices.filter((d) => d.type === "server")).toHaveLength(2);
  });
});

describe("documentación de instalación", () => {
  it("exporta inventarios, plantillas por switch y toda la segmentación de la escena", () => {
    const p = make();
    const files = buildExportFiles(p);
    expect(files.some((f) => f.path === "INSTALACION.md")).toBe(true);
    expect(
      files.filter((f) => f.path.startsWith("config/switch-")),
    ).toHaveLength(p.devices.filter((d) => d.type === "switch").length);
    const router = files.find(
      (f) => f.path === "config/router-routeros7.rsc",
    )!.content;
    expect(router.indexOf("se requiere configuracion de red vacia")).toBeLessThan(router.indexOf("/ipv6 settings set"));
    expect(router).not.toContain("reset-configuration");
    p.subnets.forEach((s) => {
      expect(router).toContain(`address=${s.gateway}/${s.cidr}`);
      expect(router).toContain(`vlan-id=${s.vlan}`);
    });
    const guide = files.find((f) => f.path === "INSTALACION.md")!.content;
    expect(guide).toContain("UDP67/68");
    expect(guide).toContain("SMB3");
    expect(guide).toContain("no una lectura en vivo");
    [
      "POST https://api.openai.com/v1/chat/completions",
      "POST https://api.anthropic.com/v1/messages",
      "POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
      "POST {baseUrl}/chat/completions",
      "GET | /rest/interface",
      "PUT | /rest/ip/address",
      "PATCH | /rest/ip/address/{id}",
      "DELETE | /rest/ip/address/{id}",
      "POST | /rest/interface/print",
    ].forEach((method) => expect(guide).toContain(method));
    expect(router).toContain("set www-ssl disabled=yes");
    const mgmt = p.subnets.find((s) => s.vlan === 10)!;
    expect(p.devices.some((d) => d.ip === mgmt.lastUsableIp)).toBe(false);
    expect(guide).toContain(`IP estática ${mgmt.lastUsableIp}/${mgmt.cidr}`);
    expect(
      files.find((f) => f.path === "config/switch-core-01.cfg")!.content,
    ).toContain(
      "interface GigabitEthernet1/0/2\n description ESTACION_TECNICA_VLAN10",
    );
    const ap = p.devices.find((d) => d.type === "ap")!;
    const apLink = p.links.find((l) => l.to === ap.id)!;
    const apSwitch = files.find(
      (f) => f.path === `config/switch-${apLink.from}.cfg`,
    )!.content;
    expect(apSwitch).toContain("switchport nonegotiate");
    expect(apSwitch).toContain("spanning-tree portfast trunk");
    expect(
      files.find((f) => f.path === "config/puestos-y-servidores.md")!.content,
    ).toContain("Set-NetIPInterface");
    const restored = validatePlan(
      JSON.parse(files.find((f) => f.path === "proyecto.retech.json")!.content),
    );
    expect(restored.devices).toEqual(p.devices);
    const routing = JSON.parse(
      files.find((f) => f.path === "rutas-cableado.json")!.content,
    );
    expect(routing.units).toBe("m");
    expect(routing.floorHeight).toBe(3.6);
    expect(routing.links).toHaveLength(p.links.length);
    for (const l of routing.links) {
      expect(l.points).toEqual(
        linkPath(
          p.devices.find((d) => d.id === l.from)!,
          p.devices.find((d) => d.id === l.to)!,
        ),
      );
      expect(l.length).toBe(p.links.find((x) => x.id === l.id)!.length);
    }
  });
  it("neutraliza fórmulas de Excel en CSV", () => {
    expect(csvCell("=cmd(1)")).toBe('"\'=cmd(1)"');
    expect(csvCell("  +SUM(A1)")).toBe('"\'  +SUM(A1)"');
    expect(csvCell('a"b')).toBe('"a""b"');
  });
});

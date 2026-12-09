import { describe, expect, it } from "vitest";
import { addRoom, applyProjectEdits, moveDevice, rebuildDesign, removeRoom, resetProjectEdits, updateCableRoute, updateRoom } from "../src/domain/edits";
import { createLocalDesign, createPlan } from "../src/domain/planner";
import { DEFAULT_BUDGET_SETTINGS, DEFAULT_ENGINEERING_PROFILE } from "../src/domain/profiles";
import { estimatedPathLength, linkPath, resolveLinkPath } from "../src/domain/routes";
import { sampleBrief } from "../src/domain/sample";
import { validateBudgetSettings, validateEngineeringProfile, validatePlan, validateProjectEdits } from "../src/domain/schema";
import type { Plan, ProjectEdits } from "../src/domain/types";

const empty = (): ProjectEdits => ({ devicePlacements: [], cableRoutes: [] });
const fixture = (): Plan => { const brief = structuredClone(sampleBrief); return createPlan(brief, createLocalDesign(brief), "local"); };
const pc = (plan: Plan) => plan.devices.find((device) => device.type === "computer")!;

describe("device and room edits", () => {
  it("moves devices atomically without changing addresses, identifiers or topology", () => {
    const original = fixture(); const before = JSON.stringify(original); const computer = pc(original);
    const moved = moveDevice(original, computer.id, computer.x + .2, computer.z + .1);
    expect(JSON.stringify(original)).toBe(before);
    expect(pc(moved)).toEqual({ ...computer, x: computer.x + .2, z: computer.z + .1 });
    expect(moved.devices.map((device) => [device.id, device.ip, device.vlan])).toEqual(original.devices.map((device) => [device.id, device.ip, device.vlan]));
    expect(moved.links.map((link) => [link.id, link.from, link.to, link.medium])).toEqual(original.links.map((link) => [link.id, link.from, link.to, link.medium]));
    for (const link of moved.links) expect(link.length).toBe(estimatedPathLength(resolveLinkPath(moved, link)));
  });

  it("rejects wrong departments/floors, out of room furniture and overlapping equipment", () => {
    const original = fixture(); const computer = pc(original); const room = original.design.rooms.find((item) => item.id === computer.roomId)!;
    const other = original.devices.find((device) => device.type === "computer" && device.id !== computer.id && device.roomId === computer.roomId)!;
    const before = JSON.stringify(original);
    expect(() => moveDevice(original, computer.id, room.x + .2, computer.z)).toThrow(/mobiliario/);
    expect(() => moveDevice(original, computer.id, other.x, other.z)).toThrow(/solapa/);
    const wrongRoom = original.design.rooms.find((item) => item.floor === computer.floor && item.type === "meeting")!;
    expect(() => moveDevice(original, computer.id, wrongRoom.x + 1, wrongRoom.z + 1, wrongRoom.id)).toThrow(/departamento/);
    const upstairs = original.design.rooms.find((item) => item.floor === 1)!;
    expect(() => moveDevice(original, computer.id, upstairs.x + 1, upstairs.z + 1, upstairs.id)).toThrow(/planta/);
    const server = original.devices.find((device) => device.type === "server")!;
    expect(() => moveDevice(original, server.id, room.x + 1, room.z + 1, room.id)).toThrow(/técnica/);
    expect(() => moveDevice(original, "missing-device", 1, 1)).toThrow(/No existe/);
    expect(JSON.stringify(original)).toBe(before);
  });

  it("allows AP relocation on the same floor, keeps rack/server separation and checks finite values", () => {
    const original = fixture(); const ap = original.devices.find((device) => device.type === "ap" && device.floor === 0)!;
    const room = original.design.rooms.find((item) => item.type === "reception" && item.floor === 0)!;
    const moved = moveDevice(original, ap.id, room.x + .6, room.z + .6, room.id);
    expect(moved.devices.find((device) => device.id === ap.id)!.roomId).toBe(room.id);
    const server = original.devices.find((device) => device.type === "server")!;
    const rack = original.devices.find((device) => device.type === "rack" && device.floor === 0)!;
    expect(() => moveDevice(original, server.id, rack.x + .6, rack.z)).toThrow(/solapa/);
    expect(() => moveDevice(original, ap.id, NaN, room.z + 1)).toThrow(/ediciones/);
  });

  it("translates manual placements with their room and preserves project metadata", () => {
    const original = fixture(); original.engineering = { ...DEFAULT_ENGINEERING_PROFILE, accessPoeBudgetWatts: 250 }; original.budget = { ...DEFAULT_BUDGET_SETTINGS, unitPrices: { computer: 850 } };
    original.floorPlanReferences = [{ id: "floor-0", name: "floor.png", floor: 0, width: 1000, height: 800, reference: "source", assetId: "a".repeat(64) }];
    const computer = pc(original); const moved = moveDevice(original, computer.id, computer.x + .2, computer.z + .1);
    const room = moved.design.rooms.find((item) => item.id === computer.roomId)!;
    const shifted = updateRoom(moved, room.id, { x: room.x + .2 });
    expect(pc(shifted).x).toBeCloseTo(computer.x + .4);
    expect(pc(shifted).z).toBeCloseTo(computer.z + .1);
    expect(shifted.id).toBe(original.id); expect(shifted.createdAt).toBe(original.createdAt);
    expect(shifted.floorPlanReferences).toEqual(original.floorPlanReferences);
    expect(shifted.engineering).toEqual(original.engineering); expect(shifted.budget).toEqual(original.budget);
    const restored = validatePlan(JSON.parse(JSON.stringify(shifted)));
    expect(restored.devices).toEqual(shifted.devices); expect(restored.edits).toEqual(shifted.edits);
    expect(restored.floorPlanReferences?.[0].assetId).toBe("a".repeat(64));
  });

  it("adds/removes optional rooms and atomically rejects removal of departments or required technical rooms", () => {
    const original = fixture(); const room = original.design.rooms.find((item) => item.department === original.brief.departments[0].name)!;
    const withSpace = updateRoom(original, room.id, { width: room.width - 4 });
    const added = addRoom(withSpace, { id: "extra-room", name: "Sala adicional", type: "meeting", floor: 0, x: 28, z: 1, width: 3, depth: 3 });
    expect(added.design.rooms.some((item) => item.id === "extra-room")).toBe(true);
    const removed = removeRoom(added, "extra-room"); expect(removed.design).toEqual(withSpace.design);
    expect(() => removeRoom(original, room.id)).toThrow(/mueve los equipos antes/);
    expect(() => removeRoom(original, "tech-0")).toThrow(/mueve los equipos antes/);
    const before = JSON.stringify(original);
    expect(() => updateRoom(original, room.id, { width: 1 })).toThrow();
    expect(() => updateRoom(original, room.id, { id: "renamed" })).toThrow(/identificador/);
    expect(() => rebuildDesign(original, { ...original.design, rooms: [] })).toThrow();
    expect(JSON.stringify(original)).toBe(before);
  });

  it("resets overrides while retaining the edited layout and metadata", () => {
    const original = fixture(); const computer = pc(original);
    const changed = moveDevice(original, computer.id, computer.x + .2, computer.z + .1);
    const reset = resetProjectEdits(changed);
    expect(reset.devices).toEqual(original.devices); expect(reset.edits).toEqual(empty());
    expect(reset.design).toEqual(changed.design); expect(reset.id).toBe(original.id);
    expect(applyProjectEdits(changed, empty()).devices).toEqual(original.devices);
  });

  it("keeps every device fixed when adding or renaming rooms and translates all devices with a room", () => {
    const original = fixture(); const room = original.design.rooms.find((item) => item.department === original.brief.departments[0].name)!;
    const renamed = updateRoom(original, room.id, { name: "Administración renovada" });
    expect(renamed.devices).toEqual(original.devices);
    const shifted = updateRoom(original, room.id, { x: room.x + .15 });
    for (const before of original.devices) {
      const after = shifted.devices.find((device) => device.id === before.id)!;
      expect(after.x).toBeCloseTo(before.x + (before.roomId === room.id ? .15 : 0)); expect(after.z).toBe(before.z);
    }
    const withSpace = updateRoom(original, room.id, { width: room.width - 4 });
    const added = addRoom(withSpace, { id: "addition", name: "Nueva sala", type: "meeting", floor: 0, x: 28, z: 1, width: 3, depth: 3 });
    expect(added.devices).toEqual(withSpace.devices);
    const upstairsMeeting = original.design.rooms.find((item) => item.id === "meeting-1")!;
    const resized = updateRoom(original, upstairsMeeting.id, { depth: 2.5 });
    expect(resized.devices).toEqual(original.devices);
  });
});

describe("manual cable corridors", () => {
  it("preserves orthogonal routes across moved endpoints and roundtrip save/open", () => {
    const original = fixture(); const computer = pc(original); const link = original.links.find((item) => item.to === computer.id)!;
    const from = original.devices.find((device) => device.id === link.from)!;
    const via: [number, number, number][] = [[from.x, 1.65, from.z], [from.x, 1.65, .6], [computer.x, 1.65, .6], [computer.x, 1.65, computer.z]];
    const routed = updateCableRoute(original, link.id, via);
    const moved = moveDevice(routed, computer.id, computer.x + .2, computer.z + .1);
    const points = resolveLinkPath(moved, moved.links.find((item) => item.id === link.id)!);
    expect(points[0]).toEqual([from.x, from.floor * 3.6 + .85, from.z]);
    expect(points.at(-1)).toEqual([computer.x + .2, computer.floor * 3.6 + .82, computer.z + .1]);
    for (let index = 1; index < points.length; index++) expect(points[index].filter((value, axis) => Math.abs(value - points[index - 1][axis]) > 1e-6).length).toBeLessThanOrEqual(1);
    expect(moved.links.find((item) => item.id === link.id)!.length).toBe(estimatedPathLength(points));
    expect(validatePlan(JSON.parse(JSON.stringify(moved))).links).toEqual(moved.links);
    const reset = updateCableRoute(moved, link.id, []);
    expect(reset.edits!.cableRoutes).toEqual([]);
    expect(resolveLinkPath(reset, reset.links.find((item) => item.id === link.id)!)).toEqual(linkPath(reset.devices.find((device) => device.id === from.id)!, pc(reset)));
  });

  it("rescales physical route floors consistently in exploded view", () => {
    const original = fixture(); const link = original.links.find((item) => original.devices.find((device) => device.id === item.from)!.floor !== original.devices.find((device) => device.id === item.to)!.floor)!;
    const from = original.devices.find((device) => device.id === link.from)!; const to = original.devices.find((device) => device.id === link.to)!;
    const routed = updateCableRoute(original, link.id, linkPath(from, to).slice(1, -1));
    expect(resolveLinkPath(routed, link, 7)).toEqual(linkPath(from, to, 7));
  });

  it("rejects diagonal, non-finite, excessive, out of volume and unknown cable edits", () => {
    const original = fixture(); const id = original.links[0].id; const before = JSON.stringify(original);
    expect(() => updateCableRoute(original, id, [[1, 1.65, 1], [2, 1.65, 2]])).toThrow(/diagonal/);
    expect(() => updateCableRoute(original, id, [[-1, 1, 1]])).toThrow(/volumen/);
    expect(() => updateCableRoute(original, id, [[1, original.brief.floors * 3.6 + 1, 1]])).toThrow(/volumen/);
    expect(() => updateCableRoute(original, id, [[Infinity, 1, 1]])).toThrow();
    expect(() => updateCableRoute(original, id, Array.from({ length: 33 }, () => [1, 1, 1]))).toThrow();
    expect(() => updateCableRoute(original, "unknown", [])).toThrow(/No existe/);
    expect(JSON.stringify(original)).toBe(before);
  });
});

describe("untrusted project edits and profiles", () => {
  it("rejects forged placement/routing references and duplicate edit records during import", () => {
    const original = fixture(); const computer = pc(original); const placement = { deviceId: computer.id, roomId: computer.roomId, x: computer.x, z: computer.z };
    expect(() => validatePlan({ ...original, edits: { devicePlacements: [{ ...placement, deviceId: "unknown" }], cableRoutes: [] } })).toThrow(/No existe/);
    expect(() => validatePlan({ ...original, edits: { devicePlacements: [placement, placement], cableRoutes: [] } })).toThrow(/varias posiciones/);
    expect(() => validatePlan({ ...original, edits: { devicePlacements: [], cableRoutes: [{ linkId: "unknown", via: [[1, 1, 1]] }] } })).toThrow(/No existe/);
    expect(() => validateProjectEdits({ ...empty(), cableRoutes: [{ linkId: "cable-1", via: [] }, { linkId: "cable-1", via: [] }] }, original.brief)).toThrow(/varias rutas/);
  });

  it("ignores forged IPs and strips secrets while preserving valid edit metadata", () => {
    const original = fixture(); const computer = pc(original); const moved = moveDevice(original, computer.id, computer.x + .2, computer.z + .1);
    const tainted = JSON.parse(JSON.stringify(moved)); tainted.devices[0].ip = "8.8.8.8"; tainted.edits.secret = "SECRET"; tainted.edits.devicePlacements[0].apiKey = "SECRET";
    tainted.engineering = { ...DEFAULT_ENGINEERING_PROFILE, secret: "SECRET" };
    tainted.budget = { ...DEFAULT_BUDGET_SETTINGS, unitPrices: { computer: 800 }, secret: "SECRET" };
    const restored = validatePlan(tainted);
    expect(restored.devices).toEqual(moved.devices); expect(JSON.stringify(restored)).not.toContain("SECRET");
    expect(restored.engineering).toEqual(DEFAULT_ENGINEERING_PROFILE); expect(restored.budget!.unitPrices.computer).toBe(800);
  });

  it("validates bounded engineering/budget settings and returns isolated defaults", () => {
    expect(validateEngineeringProfile()).toEqual(DEFAULT_ENGINEERING_PROFILE);
    const budget = validateBudgetSettings(); budget.unitPrices.computer = 500; expect(DEFAULT_BUDGET_SETTINGS.unitPrices).toEqual({});
    expect(() => validateEngineeringProfile({ ...DEFAULT_ENGINEERING_PROFILE, accessCopperPorts: 0 })).toThrow(/perfil técnico/);
    expect(() => validateEngineeringProfile({ ...DEFAULT_ENGINEERING_PROFILE, apWatts: NaN })).toThrow();
    expect(() => validateBudgetSettings({ ...DEFAULT_BUDGET_SETTINGS, laborHours: -1 })).toThrow(/presupuesto/);
    expect(() => validateBudgetSettings({ ...DEFAULT_BUDGET_SETTINGS, unitPrices: Object.fromEntries([["__proto__", 10]]) })).toThrow();
    expect(() => validateBudgetSettings({ ...DEFAULT_BUDGET_SETTINGS, unitPrices: { router: Infinity } })).toThrow();
    const original = fixture();
    expect(() => validatePlan({ ...original, floorPlanReferences: [{ id: "p0", name: "floor.png", floor: 0, width: 1000, height: 800, reference: "source", assetId: "../invalid" }] })).toThrow();
  });
});

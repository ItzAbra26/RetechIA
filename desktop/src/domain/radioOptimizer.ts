import type { APRadioProfile, DevicePlacement, Plan } from "./types";
import { pointInFloor } from "./architecture";
import { roomContainsRectangle } from "./geometry";
import { radioFor, spectralOverlap, validChannel } from "./radios";
import { rfSettingsFor, signalEvaluator } from "./rf";
export interface RadioProposal {
  placements: DevicePlacement[];
  radios: APRadioProfile[];
  beforePercent: number;
  afterPercent: number;
  samples: number;
  note: string;
}
export function optimizeRadios(
  plan: Plan,
  floor: number,
  channels: number[],
): RadioProposal {
  const settings = rfSettingsFor(plan),
    aps = plan.devices.filter(
      (d) =>
        d.type === "ap" &&
        d.floor === floor &&
        radioFor(plan, d.id, settings).enabled,
    );
  if (!aps.length || aps.length > 12)
    throw new Error("La propuesta admite de 1 a 12 AP activos por planta.");
  if (
    !channels.length ||
    channels.length > 32 ||
    channels.some((c) => !validChannel(settings.band, c))
  )
    throw new Error(
      "Introduce entre 1 y 32 canales válidos para la banda seleccionada.",
    );
  const samples: { x: number; z: number; floor: number }[] = [];
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < 10; col++) {
      const x = ((col + 0.5) * plan.brief.width) / 10,
        z = ((row + 0.5) * plan.brief.depth) / 10;
      if (pointInFloor(plan, floor, x, z)) samples.push({ x, z, floor });
    }
  if (!samples.length)
    throw new Error("El contorno de planta no tiene muestras útiles.");
  const all = plan.devices
      .filter((d) => d.type === "ap")
      .map((d) => ({ ...d })),
    evaluate = signalEvaluator(plan);
  const score = () => {
    let covered = 0,
      sum = 0;
    for (const p of samples) {
      const best = Math.max(...all.map((ap) => evaluate(ap, p)));
      if (best >= settings.targetDbm) covered++;
      sum += Math.max(-100, Math.min(-40, best));
    }
    return {
      value: covered * 100 + sum,
      percent: (100 * covered) / samples.length,
    };
  };
  const before = score(),
    candidates: DevicePlacement[] = [];
  for (const room of plan.design.rooms.filter((r) => r.floor === floor))
    for (const fx of [0.2, 0.5, 0.8])
      for (const fz of [0.2, 0.5, 0.8]) {
        const x = room.x + room.width * fx,
          z = room.z + room.depth * fz;
        if (!roomContainsRectangle(room, x - 0.3, z - 0.3, 0.6, 0.6)) continue;
        if (
          plan.devices.some(
            (d) =>
              d.floor === floor &&
              d.type !== "ap" &&
              (d.type === "computer"
                ? Math.abs(d.x - x) < 1 && z - d.z > -0.75 && z - d.z < 1.3
                : Math.hypot(d.x - x, d.z - z) < 1.1),
          )
        )
          continue;
        candidates.push({ deviceId: "", roomId: room.id, x, z });
      }
  const pool = candidates
    .filter((_, i) => i % Math.max(1, Math.ceil(candidates.length / 64)) === 0)
    .slice(0, 64);
  for (const selected of aps) {
    const ap = all.find((d) => d.id === selected.id)!;
    let best = { ...ap },
      bestScore = score().value;
    for (const p of pool) {
      if (
        all.some(
          (other) =>
            other.id !== ap.id &&
            other.floor === floor &&
            Math.hypot(other.x - p.x, other.z - p.z) < 0.65,
        )
      )
        continue;
      ap.x = p.x;
      ap.z = p.z;
      ap.roomId = p.roomId;
      const value = score().value;
      if (value > bestScore) {
        best = { ...ap };
        bestScore = value;
      }
    }
    Object.assign(ap, best);
  }
  const placements = all
      .filter((a) => a.floor === floor)
      .map(({ id, roomId, x, z }) => ({ deviceId: id, roomId, x, z })),
    radios = aps.map((ap) => ({ ...radioFor(plan, ap.id, settings) }));
  for (const r of radios) {
    const ap = all.find((a) => a.id === r.apId)!;
    let best = channels[0],
      bestScore = Infinity;
    for (const channel of channels) {
      let cost = 0;
      for (const other of radios)
        if (other.apId !== r.apId) {
          const peer = all.find((a) => a.id === other.apId)!;
          cost +=
            10 ** (evaluate(peer, { x: ap.x, z: ap.z, floor: ap.floor }) / 10) *
            spectralOverlap({ ...r, channel }, other);
        }
      if (cost < bestScore) {
        bestScore = cost;
        best = channel;
      }
    }
    r.channel = best;
  }
  return {
    placements,
    radios,
    beforePercent: before.percent,
    afterPercent: score().percent,
    samples: samples.length,
    note: "Búsqueda de hasta 64 posiciones y 100 muestras; mejora local de RSSI y reparto de canales. No aplica cambios al hardware. Revisa canales, ancho, potencia y límites de tu región.",
  };
}

import type { APRadioProfile, Plan, RFSettings } from "./types";
import { modelFor } from "./catalogue";
import { floorHeight } from "./architecture";
export function validChannel(band: RFSettings["band"], channel: number) {
  return (
    Number.isInteger(channel) &&
    (band === "2.4"
      ? channel >= 1 && channel <= 14
      : band === "5"
        ? [
            36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124,
            128, 132, 136, 140, 144, 149, 153, 157, 161, 165, 169, 173, 177,
          ].includes(channel)
        : channel >= 1 && channel <= 233 && (channel - 1) % 4 === 0)
  );
}
export function frequencyMHz(band: RFSettings["band"], channel: number) {
  return band === "2.4"
    ? channel === 14
      ? 2484
      : 2407 + channel * 5
    : band === "5"
      ? 5000 + channel * 5
      : 5950 + channel * 5;
}
export function radioFor(
  plan: Plan,
  apId: string,
  settings: RFSettings,
): APRadioProfile {
  const explicit = plan.radios?.find(
    (r) => r.apId === apId && r.band === settings.band,
  );
  if (explicit) return explicit;
  const model = modelFor(plan, apId),
    wifi = model?.wifi,
    ap = plan.devices.find((d) => d.id === apId);
  const gain =
    model?.id === "ubiquiti-u6-plus" && settings.band === "2.4"
      ? 3
      : (wifi?.gainDbi ?? 0);
  return {
    apId,
    band: settings.band,
    channel: settings.band === "2.4" ? 1 : settings.band === "5" ? 36 : 5,
    widthMHz: 20,
    powerDbm: Math.min(settings.txPowerDbm, wifi?.maxTxDbm ?? 40),
    gainDbi: gain,
    heightM: Math.min(
      settings.apHeight,
      floorHeight(plan, ap?.floor ?? 0) - 0.1,
    ),
    azimuthDeg: 0,
    beamwidthDeg: 360,
    activeClients: 10,
    mbpsPerClient: 5,
    noiseFloorDbm: -95,
    enabled: !wifi || wifi.bands.includes(settings.band),
  };
}
export function validateRadios(radios: APRadioProfile[], plan: Plan) {
  if (new Set(radios.map((r) => `${r.apId}:${r.band}`)).size !== radios.length)
    throw new Error("Un AP tiene más de un perfil para la misma banda.");
  for (const r of radios) {
    const ap = plan.devices.find((d) => d.id === r.apId && d.type === "ap"),
      wifi = modelFor(plan, r.apId)?.wifi;
    if (
      !ap ||
      !validChannel(r.band, r.channel) ||
      r.heightM > floorHeight(plan, ap.floor) ||
      (r.band === "2.4" && r.widthMHz > 40)
    )
      throw new Error(
        "Revisa el AP, canal, ancho y altura del perfil de radio.",
      );
    if (
      r.enabled &&
      wifi &&
      (!wifi.bands.includes(r.band) ||
        r.powerDbm > wifi.maxTxDbm ||
        r.widthMHz > wifi.maxWidthMHz)
    )
      throw new Error(
        "El perfil de radio supera las capacidades del modelo de AP seleccionado.",
      );
  }
  return radios;
}
export function spectralOverlap(a: APRadioProfile, b: APRadioProfile) {
  if (!a.enabled || !b.enabled || a.band !== b.band) return 0;
  const fa = frequencyMHz(a.band, a.channel),
    fb = frequencyMHz(b.band, b.channel);
  return (
    Math.max(
      0,
      Math.min(fa + a.widthMHz / 2, fb + b.widthMHz / 2) -
        Math.max(fa - a.widthMHz / 2, fb - b.widthMHz / 2),
    ) / Math.max(a.widthMHz, b.widthMHz)
  );
}

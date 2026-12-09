import type { BudgetSettings, EngineeringProfile, RFSettings } from "./types";

export const DEFAULT_ENGINEERING_PROFILE: EngineeringProfile = Object.freeze({
  accessCopperPorts: 24,
  accessFiberPorts: 2,
  coreCopperPorts: 24,
  coreFiberPorts: 24,
  accessPoeBudgetWatts: 185,
  apWatts: 18,
  rackUnits: 24,
  serverRackUnits: 2,
});

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = Object.freeze({
  currency: "EUR",
  unitPrices: Object.freeze({}),
  laborHours: 0,
  laborRate: 0,
  taxPercent: 0,
  contingencyPercent: 10,
  notes: "",
});

export const DEFAULT_RF_SETTINGS: RFSettings = Object.freeze({
  band: "5",
  txPowerDbm: 20,
  pathLossExponent: 3,
  wallLossDb: 6,
  floorLossDb: 18,
  receiverHeight: 1.2,
  apHeight: 2.7,
  targetDbm: -67,
  gridStep: 1,
  calibrationOffsetDb: 0,
});

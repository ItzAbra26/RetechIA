import { expect } from "@playwright/test";

export async function checkProfessionalFeatures(page) {
  expect(await page.evaluate(() => ["listProjects","autosaveProject","exportReport","loadFloorPlanAsset"].every(key=>typeof window.retech?.[key]==="function"))).toBe(true);
  await page.getByRole("tab",{name:"Editor 2D",exact:true}).click();
  await expect(page.getByTestId("floor-editor-svg")).toBeVisible();
  await page.getByRole("button",{name:"Ampliar editor",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Editor ampliado de planta",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Restaurar editor",exact:true}).click();
  await page.getByRole("tab",{name:"Cobertura Wi-Fi",exact:true}).click();
  await expect(page.getByTestId("coverage-map")).toBeVisible();
  expect(await page.locator(".coverage-cell-layer rect").count()).toBeGreaterThan(0);
  await page.getByRole("tab",{name:"Vista 3D",exact:true}).click();
  console.log("PASS packaged 0.4 features: native workspace bridge, expanded editor, RF prediction map.");
}

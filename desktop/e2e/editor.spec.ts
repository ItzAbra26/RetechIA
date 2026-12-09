import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Plan } from '../src/domain/types';

let app: ElectronApplication | undefined;
let page: Page;
let profile: string;
let errors: string[];

test.beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), 'retech-editor-'));
  errors = [];
  const env: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  env.RETECH_USER_DATA = profile; env.RETECH_HEADLESS = '1';
  delete env.ELECTRON_RUN_AS_NODE;
  if (process.env.RETECH_E2E_DEV) env.RETECH_DEV_URL = 'http://127.0.0.1:5173'; else delete env.RETECH_DEV_URL;
  app = await electron.launch({ args: ['.', '--enable-unsafe-swiftshader'], cwd: process.cwd(), env, timeout: 30000 });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await expect(page.getByRole('dialog', { name: 'Tu IA. Tu espacio de trabajo.' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('tab', { name: 'Editor 2D', exact: true }).click();
  await expect(page.getByTestId('floor-editor-svg')).toBeVisible();
  await page.getByLabel('Planta del editor', { exact: true }).selectOption('0');
});

test.afterEach(async () => {
  try { await app?.close(); }
  finally {
    app = undefined;
    if (profile && path.basename(profile).startsWith('retech-editor-')) await rm(profile, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  }
});

async function storedPlan() {
  return page.evaluate(() => JSON.parse(localStorage.getItem('retech-project')!) as Plan);
}
async function screenPoint(x: number, z: number) {
  return page.getByTestId('floor-editor-svg').evaluate((element, point) => {
    const matrix = (element as SVGSVGElement).getScreenCTM();
    if (!matrix) throw new Error('El SVG no tiene una transformación de pantalla.');
    const transformed = new DOMPoint(point.x, point.z).matrixTransform(matrix);
    return { x: transformed.x, y: transformed.y };
  }, { x, z });
}
async function clickWorld(x: number, z: number) { const point = await screenPoint(x, z); await page.mouse.click(point.x, point.y); }

test('editor 2D: coordenadas, arrastre, deshacer/rehacer, salas, rutas y persistencia compartida', async () => {
  test.setTimeout(150000);
  const editor = page.getByTestId('floor-editor');
  const original = await storedPlan();
  const computer = original.devices.find(device => device.floor === 0 && device.type === 'computer')!;
  const firstZ = Math.round((computer.z + .25) * 1000) / 1000;
  await editor.getByLabel('Seleccionar equipo del plano', { exact: true }).selectOption(computer.id);
  await editor.getByLabel('Posición Z del equipo', { exact: true }).fill(String(firstZ));
  await editor.getByRole('button', { name: 'Aplicar posición', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).devices.find(device => device.id === computer.id)!.z).toBeCloseTo(firstZ, 5);
  await expect(page.getByRole('button', { name: 'Deshacer', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).devices.find(device => device.id === computer.id)!.z).toBeCloseTo(computer.z, 5);
  await page.getByRole('button', { name: 'Rehacer', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).devices.find(device => device.id === computer.id)!.z).toBeCloseTo(firstZ, 5);
  const from = await screenPoint(computer.x, firstZ);
  const to = await screenPoint(computer.x, firstZ + .25);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
  const dragZ = Math.round((firstZ + .25) * 4) / 4;
  await expect.poll(async () => (await storedPlan()).devices.find(device => device.id === computer.id)!.z).toBeCloseTo(dragZ, 5);
  expect((await storedPlan()).edits?.devicePlacements.some(placement => placement.deviceId === computer.id)).toBe(true);

  const meeting = original.design.rooms.find(room => room.floor === 0 && room.type === 'meeting')!;
  await editor.getByLabel('Seleccionar sala del plano', { exact: true }).selectOption(meeting.id);
  await editor.getByLabel('Nombre de la sala', { exact: true }).fill('Sala de coordinación');
  await editor.getByLabel('Fondo de la sala', { exact: true }).fill('3');
  await editor.getByRole('button', { name: 'Aplicar sala', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).design.rooms.find(room => room.id === meeting.id)?.name).toBe('Sala de coordinación');
  expect((await storedPlan()).design.rooms.find(room => room.id === meeting.id)?.depth).toBe(3);
  await editor.getByLabel('Tipo de nueva sala', { exact: true }).selectOption('utility');
  await editor.getByRole('button', { name: 'Buscar espacio de 3 × 3 m', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).design.rooms.length).toBe(original.design.rooms.length + 1);
  const auxiliary = (await storedPlan()).design.rooms.find(room => !original.design.rooms.some(previous => previous.id === room.id))!;
  expect(auxiliary.type).toBe('utility');
  await editor.getByRole('button', { name: 'Eliminar sala auxiliar', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).design.rooms.length).toBe(original.design.rooms.length);

  const access = original.links.find(link => link.from === computer.id || link.to === computer.id)!;
  await editor.getByRole('button', { name: 'Cables', exact: true }).click();
  await editor.getByLabel('Seleccionar cable del plano', { exact: true }).selectOption(access.id);
  await editor.getByRole('button', { name: 'Trazar ruta', exact: true }).click();
  await clickWorld(8, 5); await clickWorld(12, 5);
  await editor.getByRole('button', { name: 'Guardar ruta', exact: true }).click();
  await expect.poll(async () => (await storedPlan()).edits?.cableRoutes.find(route => route.linkId === access.id)?.via.length ?? 0).toBeGreaterThan(0);
  const routed = await storedPlan();
  const route = routed.edits!.cableRoutes.find(item => item.linkId === access.id)!;
  expect(route.via.every(point => point[1] === 1.65)).toBe(true);
  expect(route.via.some(point => point[0] === 8 && point[2] === 5)).toBe(true);
  expect(route.via.some(point => point[0] === 12 && point[2] === 5)).toBe(true);
  await editor.getByRole('button', { name: 'Medir', exact: true }).click();
  await clickWorld(10, 15); await clickWorld(13, 19);
  await expect(editor.locator('.editor-measure-panel h4')).toHaveText('5.00 m');
  await editor.getByRole('button', { name: 'Seleccionar', exact: true }).click();
  await editor.getByLabel('Seleccionar equipo del plano', { exact: true }).selectOption(computer.id);
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/editor-desktop.png' });
  // Both views receive the same selected equipment identifier and edited plan.
  await page.getByRole('tab', { name: 'Vista 3D', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Detalle del equipo', exact: true })).toBeVisible();
  await expect(page.locator('.device-details')).toContainText(computer.ip!);
  await page.getByRole('tab', { name: 'Editor 2D', exact: true }).click();
  const file = path.join(profile, 'editor.retech.json');
  await app!.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, file);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Proyecto guardado');
  const saved = JSON.parse(await readFile(file, 'utf8')) as Plan;
  expect(saved.edits).toEqual((await storedPlan()).edits);
  expect(saved.design.rooms.find(room => room.id === meeting.id)?.name).toBe('Sala de coordinación');
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await app!.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, file);
  await page.getByRole('button', { name: 'Abrir proyecto', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Proyecto abierto');
  const reopened = await storedPlan();
  expect(reopened.edits).toEqual(saved.edits);
  expect(reopened.devices.find(device => device.id === computer.id)?.z).toBeCloseTo(dragZ, 5);
  expect(errors).toEqual([]);
});

test('editor 2D: rechaza equipos fuera de sala, protege geometría y permite zoom y consulta sin arrastrar', async () => {
  const editor = page.getByTestId('floor-editor');
  const original = await storedPlan();
  const computer = original.devices.find(device => device.floor === 0 && device.type === 'computer')!;
  await editor.getByLabel('Seleccionar equipo del plano', { exact: true }).selectOption(computer.id);
  await editor.getByLabel('Posición X del equipo', { exact: true }).fill('-2');
  await editor.getByRole('button', { name: 'Aplicar posición', exact: true }).click();
  await expect(editor.getByRole('status')).toContainText(/fuera|sala|negativ|l[ií]mite|inv[aá]lid|greater|mayor/i);
  expect((await storedPlan()).devices).toEqual(original.devices);
  const meeting = original.design.rooms.find(room => room.floor === 0 && room.type === 'meeting')!;
  await editor.getByLabel('Seleccionar sala del plano', { exact: true }).selectOption(meeting.id);
  await editor.getByLabel('Ancho de la sala', { exact: true }).fill('80');
  await editor.getByRole('button', { name: 'Aplicar sala', exact: true }).click();
  await expect(editor.getByRole('status')).toContainText(/fuera|edificio|solap|dimensi|planta/i);
  expect((await storedPlan()).design.rooms).toEqual(original.design.rooms);
  const svg = page.getByTestId('floor-editor-svg');
  const before = await svg.getAttribute('viewBox');
  await editor.getByRole('button', { name: 'Acercar plano', exact: true }).click();
  await expect(svg).not.toHaveAttribute('viewBox', before!);
  await editor.getByRole('button', { name: 'Encuadrar planta', exact: true }).click();
  await expect(svg).toHaveAttribute('viewBox', before!);
  await editor.locator('.editor-device-table summary').click();
  await expect(editor.locator('.editor-device-table tbody tr')).toHaveCount(original.devices.filter(device => device.floor === 0).length);
  await editor.getByRole('button', { name: `Editar posición de ${computer.label}`, exact: true }).click();
  await expect(editor.getByLabel('Posición X del equipo', { exact: true })).toHaveValue(String(Math.round(computer.x * 1000) / 1000));
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 720));
  await expect(svg).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('.app-shell')!.scrollWidth <= window.innerWidth)).toBe(true);
  const inlineBounds = await svg.boundingBox();
  expect(inlineBounds).toBeTruthy();
  await editor.getByRole('button', { name: 'Ampliar editor', exact: true }).click();
  await expect(editor).toHaveAttribute('role', 'dialog');
  await expect(editor).toHaveAttribute('aria-modal', 'true');
  await expect.poll(async () => (await svg.boundingBox())!.height).toBeGreaterThan(inlineBounds!.height + 140);
  const expandedBounds = await svg.boundingBox();
  expect(expandedBounds!.height).toBeGreaterThanOrEqual(300);
  await expect(editor.getByRole('toolbar', { name: 'Herramientas del plano', exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Restaurar editor', exact: true })).toBeVisible();
  await editor.getByLabel('Posición X del equipo', { exact: true }).scrollIntoViewIfNeeded();
  await expect(editor.getByLabel('Posición X del equipo', { exact: true })).toHaveValue(String(Math.round(computer.x * 1000) / 1000));
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/editor-expanded-1080.png' });
  await editor.getByRole('button', { name: 'Restaurar editor', exact: true }).focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="floor-editor"]'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveAttribute('role', 'region');
  await expect(editor.getByRole('button', { name: 'Ampliar editor', exact: true })).toBeFocused();
  await editor.getByRole('button', { name: 'Ampliar editor', exact: true }).click();
  await editor.getByRole('button', { name: 'Restaurar editor', exact: true }).click();
  await expect(editor).toHaveAttribute('role', 'region');
  expect(errors).toEqual([]);
});

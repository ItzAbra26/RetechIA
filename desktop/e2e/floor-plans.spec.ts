import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import type { Brief, FloorPlanReference, Plan } from '../src/domain/types';
import { createLocalDesign } from '../src/domain/planner';
import { twoPageBuildingPdf, buildingFloorPng } from '../tests/fixtures/floor-plans';

let app: ElectronApplication | undefined;
let page: Page;
let profile: string;
let errors: string[];

test.beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), 'retech-floor-plans-'));
  errors = [];
  const env: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  env.RETECH_USER_DATA = profile;
  env.RETECH_HEADLESS = '1';
  delete env.ELECTRON_RUN_AS_NODE;
  if (process.env.RETECH_E2E_DEV) env.RETECH_DEV_URL = 'http://127.0.0.1:5173';
  else delete env.RETECH_DEV_URL;
  app = await electron.launch({ args: ['.', '--enable-unsafe-swiftshader'], cwd: process.cwd(), env, timeout: 30000 });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await expect(page.getByRole('dialog', { name: 'Tu IA. Tu espacio de trabajo.' })).toBeVisible();
});

test.afterEach(async () => {
  try { await app?.close(); }
  finally {
    app = undefined;
    if (profile && path.basename(profile).startsWith('retech-floor-plans-')) {
      await rm(profile, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
    }
  }
});

function textContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => part?.type === 'text').map(part => part.text ?? '').join('\n');
}

test('PDF de dos páginas: rasteriza, asigna plantas y envía imágenes por IPC; conserva solo referencias al guardar y exportar', async () => {
  test.setTimeout(120000);
  const requests: { prompt: string; images: string[] }[] = [];
  let received: Brief | undefined;
  const server = createServer(async (req, res) => {
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const content = body.messages?.[1]?.content;
      const prompt = textContent(content);
      let response = '{"ok":true}';
      if (prompt.includes('JSON del brief:')) {
        received = JSON.parse(prompt.split('JSON del brief:\n')[1].split('\n')[0]);
        requests.push({ prompt, images: Array.isArray(content) ? content.filter(part => part?.type === 'image_url').map(part => part.image_url?.url ?? '') : [] });
        response = JSON.stringify({ ...createLocalDesign(received!), summary: 'Distribución de prueba del transporte multimodal; no demuestra interpretación real de los planos.' });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: response }, finish_reason: 'stop' }] }));
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: error instanceof Error ? error.message : 'Mock no válido' } }));
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as { port: number };
    await page.getByRole('button', { name: 'API compatible / local' }).click();
    await page.getByLabel('Modelo', { exact: true }).fill('test-vision-model');
    await page.getByLabel('URL base de la API').fill(`http://127.0.0.1:${address.port}/v1`);
    await page.getByRole('button', { name: 'Probar conexión' }).click();
    await expect(page.getByRole('status')).toContainText('Conexión correcta');
    await page.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByRole('dialog', { name: 'Diseña tu próximo espacio' })).toBeVisible();
    await page.getByLabel('Nombre del proyecto').fill('Sede con planos');
    await page.getByLabel('Describe el edificio').fill('Dos plantas. Usa los planos adjuntos para distribuir administración abajo y desarrollo y dirección arriba. Sala de servidores y recepción en planta baja.');
    await page.getByLabel('Plantas', { exact: true }).selectOption('2');
    await expect(page.getByTestId('floor-plan-dropzone')).toBeVisible();
    await page.getByLabel('Subir planos', { exact: true }).setInputFiles({ name: 'edificio.pdf', mimeType: 'application/pdf', buffer: twoPageBuildingPdf() });
    const cards = page.getByTestId('floor-plan-card');
    await expect(cards).toHaveCount(1);
    const first = cards.nth(0);
    const firstPreview = first.getByAltText('Plano edificio.pdf', { exact: true });
    await expect(firstPreview).toBeVisible();
    await expect(firstPreview).toHaveJSProperty('complete', true);
    const firstPageImage = await firstPreview.getAttribute('src');
    expect(firstPageImage).toMatch(/^data:image\/(png|jpeg);base64,/);
    await first.getByLabel('Página de edificio.pdf', { exact: true }).selectOption('2');
    await expect(first.getByLabel('Página de edificio.pdf', { exact: true })).toHaveValue('2');
    await expect.poll(() => firstPreview.getAttribute('src')).not.toBe(firstPageImage);
    await first.getByLabel('Planta del plano edificio.pdf', { exact: true }).selectOption('1');
    await first.getByLabel('Referencia de escala de edificio.pdf', { exact: true }).fill('Planta superior: fachada de 32 m y fondo de 22 m.');
    await first.getByRole('button', { name: 'Añadir otra página', exact: true }).click();
    await expect(cards).toHaveCount(2);
    const second = cards.nth(1);
    await second.getByLabel('Página de edificio.pdf', { exact: true }).selectOption('1');
    await second.getByLabel('Planta del plano edificio.pdf', { exact: true }).selectOption('0');
    await second.getByLabel('Referencia de escala de edificio.pdf', { exact: true }).fill('Planta baja: pasillo central de 2 m de ancho.');
    await expect(second.getByAltText('Plano edificio.pdf', { exact: true })).toBeVisible();
    await mkdir('artifacts', { recursive: true });
    await firstPreview.screenshot({ path: 'artifacts/floor-plan-pdf-page2.png' });
    await page.screenshot({ path: 'artifacts/floor-plan-wizard.png' });
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Diseño local', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Generar con IA', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sede con planos', exact: true })).toBeVisible();
    await expect(page.locator('.source-badge')).toHaveText('Generado con IA');
    expect(requests).toHaveLength(1);
    expect(requests[0].images).toHaveLength(2);
    for (const image of requests[0].images) {
      expect(image).toMatch(/^data:image\/(png|jpeg);base64,/);
      expect(Buffer.from(image.split(',')[1], 'base64').length).toBeGreaterThan(100);
    }
    expect(new Set(requests[0].images).size).toBe(2);
    expect(requests[0].prompt).toContain('edificio.pdf');
    expect(requests[0].prompt).toContain('fachada de 32 m');
    expect(requests[0].prompt).toContain('pasillo central de 2 m');
    expect(requests[0].prompt).toMatch(/planta\s*1/i);
    expect(requests[0].prompt).toMatch(/planta\s*2/i);
    expect(requests[0].prompt).toMatch(/p[aá]gina\s*1/i);
    expect(requests[0].prompt).toMatch(/p[aá]gina\s*2/i);
    expect(received?.floors).toBe(2);
    const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('retech-project')!) as Plan);
    expect(plan.source).toBe('ai');
    expect(plan.floorPlanReferences).toHaveLength(2);
    expect(plan.floorPlanReferences?.map(reference => reference.floor).sort()).toEqual([0, 1]);
    expect(plan.floorPlanReferences?.map(reference => reference.page).sort()).toEqual([1, 2]);
    for (const reference of plan.floorPlanReferences ?? []) {
      expect(reference.name).toBe('edificio.pdf');
      expect(reference.width).toBeGreaterThanOrEqual(64);
      expect(reference.height).toBeGreaterThanOrEqual(64);
      expect(reference.width).toBeLessThanOrEqual(2400);
      expect(reference.width * reference.height).toBeLessThanOrEqual(4_000_000);
      expect(reference).not.toHaveProperty('data');
      expect(reference).not.toHaveProperty('mimeType');
    }
    expect(JSON.stringify(plan)).not.toContain('base64,');
    const file = path.join(profile, 'planos.retech.json');
    await app!.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, file);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Proyecto guardado');
    const savedText = await readFile(file, 'utf8');
    const saved = JSON.parse(savedText) as Plan;
    expect(saved.floorPlanReferences).toEqual(plan.floorPlanReferences);
    expect(savedText).not.toContain('base64,');
    await app!.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, profile);
    await page.getByRole('button', { name: 'Exportar proyecto', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Paquete exportado');
    const bundle = (await readdir(profile)).find(name => name.startsWith('ReTech-IA-'));
    expect(bundle).toBeTruthy();
    const installation = await readFile(path.join(profile, bundle!, 'INSTALACION.md'), 'utf8');
    expect(installation).toContain('edificio.pdf');
    expect(installation).toContain('fachada de 32 m');
    expect(installation).toContain('pasillo central de 2 m');
    expect(installation).not.toContain('base64,');
    const exportedProject = await readFile(path.join(profile, bundle!, 'proyecto.retech.json'), 'utf8');
    expect((JSON.parse(exportedProject) as Plan).floorPlanReferences).toEqual(saved.floorPlanReferences);
    expect(exportedProject).not.toContain('base64,');
    const exportedReferences = await readFile(path.join(profile, bundle!, 'planos-referencia.json'), 'utf8');
    expect(JSON.parse(exportedReferences)).toEqual(saved.floorPlanReferences);
    expect(exportedReferences).not.toContain('base64,');
    await app!.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, file);
    await page.getByRole('button', { name: 'Abrir proyecto', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Proyecto abierto');
    const reopened = await page.evaluate(() => JSON.parse(localStorage.getItem('retech-project')!).floorPlanReferences as FloorPlanReference[]);
    expect(reopened).toEqual(saved.floorPlanReferences);
    expect(errors).toEqual([]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('imagen PNG: previsualizar y quitar; PDF corrupto informa el error y conserva los requisitos', async () => {
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo diseño', exact: true }).click();
  const description = 'Edificio de dos plantas con recepción accesible y sala de servidores independiente.';
  await page.getByLabel('Nombre del proyecto').fill('Requisitos conservados');
  await page.getByLabel('Describe el edificio').fill(description);
  await page.getByLabel('Ancho por planta').fill('40');
  await page.getByLabel('Subir planos', { exact: true }).setInputFiles({ name: 'planta-baja.png', mimeType: 'image/png', buffer: buildingFloorPng() });
  const cards = page.getByTestId('floor-plan-card');
  await expect(cards).toHaveCount(1);
  const preview = cards.first().getByAltText('Plano planta-baja.png', { exact: true });
  await expect(preview).toBeVisible();
  await expect(preview).toHaveJSProperty('complete', true);
  const imageSize = await preview.evaluate(image => ({ width: (image as HTMLImageElement).naturalWidth, height: (image as HTMLImageElement).naturalHeight }));
  expect(imageSize.width).toBe(320);
  expect(imageSize.height).toBe(240);
  await cards.first().getByLabel('Referencia de escala de planta-baja.png', { exact: true }).fill('Muro exterior de 40 m.');
  await cards.first().getByRole('button', { name: 'Quitar plano planta-baja.png', exact: true }).click();
  await expect(cards).toHaveCount(0);
  await page.getByLabel('Subir planos', { exact: true }).setInputFiles({ name: 'corrupto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nEste contenido no es un documento PDF valido.\n%%EOF') });
  await expect(page.getByRole('alert')).toContainText(/PDF|plano|archivo/i);
  await expect(cards).toHaveCount(0);
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('Requisitos conservados');
  await expect(page.getByLabel('Describe el edificio')).toHaveValue(description);
  await expect(page.getByLabel('Ancho por planta')).toHaveValue('40');
  await expect(page.getByRole('heading', { name: 'Campus Norte', exact: true })).toBeVisible();
  // A subsequent valid upload proves the importer recovers after the failed PDF.
  await page.getByLabel('Subir planos', { exact: true }).setInputFiles({ name: 'planta-baja.png', mimeType: 'image/png', buffer: buildingFloorPng() });
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByAltText('Plano planta-baja.png', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

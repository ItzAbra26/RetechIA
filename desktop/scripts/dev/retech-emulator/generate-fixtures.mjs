import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = path.resolve('tmp/emulator/fixtures');
await mkdir(root, { recursive: true });
const server = await createServer({ server: { middlewareMode: true } });
try {
  const { sampleBrief } = await server.ssrLoadModule('/src/domain/sample.ts');
  const { createPlan, createLocalDesign } = await server.ssrLoadModule('/src/domain/planner.ts');
  const { buildExportFiles } = await server.ssrLoadModule('/src/domain/export.ts');
  const manifest = [];
  for (const redundancy of [false, true]) {
    const brief = { ...sampleBrief, redundancy };
    const plan = createPlan(brief, createLocalDesign(brief), 'local');
    const file = buildExportFiles(plan).find(file => file.path === 'config/router-routeros7.rsc');
    if (!file) throw new Error('The current export did not generate a RouterOS template.');
    const name = redundancy ? 'router-redundant.rsc' : 'router-single.rsc';
    await writeFile(path.join(root, name), file.content, 'utf8');
    await writeFile(path.join(root, name + '.plan.json'), JSON.stringify(plan, null, 2), 'utf8');
    manifest.push({ name, sha256: createHash('sha256').update(file.content).digest('hex'), lines: file.content.split(/\r?\n/).length, redundancy });
  }
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(JSON.stringify(manifest, null, 2));
} finally { await server.close(); }

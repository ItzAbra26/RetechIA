import { RouterOSSerial, rosString } from './routeros-serial.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const port = Number(process.env.RETECH_QA_SERIAL_PORT || 49371);
const mode = process.argv.includes('--apply') ? 'apply' : 'dry-run';
const name = process.argv.includes('--redundant') ? 'router-redundant.rsc' : 'router-single.rsc';
const root = path.resolve('tmp/emulator'); await mkdir(root, { recursive: true });
const content = await readFile(path.join(root, 'fixtures', name), 'utf8');
const serial = new RouterOSSerial(port, path.join(root, `${name}.${mode}.serial.txt`));
const report = { name, mode, sha256: createHash('sha256').update(content).digest('hex'), startedAt: new Date().toISOString(), passed: false, responses: [] };
try {
  await serial.login();
  for (const command of ['/system resource print', '/system license print', '/interface ethernet print terse without-paging']) report.responses.push({ command, output: await serial.command(command) });
  const guestFile = 'retech-qa.rsc';
  const errors = /(?:syntax error\b|expected end of command|bad command name|failure:|Script Error:|input does not match|ambiguous value|invalid value)/i;
  const execute = async command => { const output = await serial.command(command); if (errors.test(output)) throw new Error(output); return output; };
  await execute(`/file remove [find where name=${rosString(guestFile)}]`);
  await execute(`/file add name=${rosString(guestFile)} contents=""`);
  for (const line of content.split(/\r?\n/)) {
    await execute(`/file set [find where name=${rosString(guestFile)}] contents=([/file get [find where name=${rosString(guestFile)}] contents] . ${rosString(line + '\r\n')})`);
  }
  report.responses.push({ command: 'uploaded file size', output: await execute(`/file print detail where name=${rosString(guestFile)}`) });
  const command = `/import file-name=${rosString(guestFile)} verbose=yes${mode === 'dry-run' ? ' dry-run' : ''}`;
  const output = await serial.command(command, 60000);
  report.responses.push({ command, output });
  report.passed = !errors.test(output) && (mode === 'apply' || /No syntax errors found/i.test(output));
  if (mode === 'apply') for (const command of ['/interface bridge print detail without-paging', '/interface vlan print terse without-paging', '/ip address print terse without-paging', '/ip dhcp-server print terse without-paging', '/ip firewall filter print terse without-paging', '/ip service print terse without-paging']) report.responses.push({ command, output: await serial.command(command) });
} catch (error) { report.error = error.message; }
finally {
  report.finishedAt = new Date().toISOString();
  await serial.close();
  const filename = path.join(root, `${name}.${mode}.result.json`); await writeFile(filename, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({ name, mode, passed: report.passed, report: filename, error: report.error }, null, 2));
  if (!report.passed) process.exitCode = 1;
}

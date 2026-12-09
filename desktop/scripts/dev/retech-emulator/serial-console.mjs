import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

// Test-only loopback serial client. Never opens SSH, a host NIC or a public socket.
const port = Number(process.env.RETECH_QA_SERIAL_PORT || 49371);
if (!Number.isInteger(port) || port < 49152 || port > 65535) throw new Error('Use an unprivileged loopback test port.');
const transcript = path.resolve('tmp/emulator/serial-console.txt');
fs.mkdirSync(path.dirname(transcript), { recursive: true });
fs.appendFileSync(transcript, `\n=== SERIAL SESSION ${new Date().toISOString()} ===\n`);
const socket = net.createConnection({ host: '127.0.0.1', port });
let state = 'data', negotiation = 0;
socket.on('data', chunk => {
  const output = [];
  for (const byte of chunk) {
    if (state === 'data') { if (byte === 255) state = 'iac'; else output.push(byte); }
    else if (state === 'iac') {
      if (byte === 255) { output.push(byte); state = 'data'; }
      else if ([251, 252, 253, 254].includes(byte)) { negotiation = byte; state = 'option'; }
      else if (byte === 250) state = 'sub'; else state = 'data';
    } else if (state === 'option') {
      if (negotiation === 251) socket.write(Buffer.from([255, [0, 1, 3].includes(byte) ? 253 : 254, byte]));
      if (negotiation === 253) socket.write(Buffer.from([255, [0, 3].includes(byte) ? 251 : 252, byte]));
      state = 'data';
    } else if (state === 'sub') { if (byte === 255) state = 'sub-iac'; }
    else if (state === 'sub-iac') state = byte === 240 ? 'data' : 'sub';
  }
  const raw = Buffer.from(output).toString('utf8');
  if (raw.includes('\x1b[6n')) socket.write('\x1b[24;132R');
  const text = raw.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x08/g, '');
  fs.appendFileSync(transcript, text); process.stdout.write(text);
});
socket.on('connect', () => { process.stdout.write(`[Connected to test VM serial on 127.0.0.1:${port}]\n`); socket.write('\r'); });
socket.on('error', error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
socket.on('close', () => process.exit());
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('data', data => {
  if (data.includes(29)) { socket.end(); process.exit(); } // Ctrl-] closes the client, not the VM.
  socket.write(data.toString().replace(/\r\n/g, '\r').replace(/\n/g, '\r'));
});
const timeout = setTimeout(() => { socket.end(); process.exit(); }, 15 * 60 * 1000);
process.on('SIGINT', () => { clearTimeout(timeout); socket.end(); process.exit(); });

import net from 'node:net';
import fs from 'node:fs';

export class RouterOSSerial {
  constructor(port, transcript) {
    this.text = ''; this.telnetState = 'data'; this.negotiation = 0;
    this.log = fs.createWriteStream(transcript, { flags: 'a' });
    this.socket = net.createConnection({ host: '127.0.0.1', port });
    this.socket.on('data', chunk => this.receive(chunk));
    this.socket.on('error', error => { this.error = error; });
    this.socket.on('close', () => { this.closed = true; });
  }
  receive(chunk) {
    const output = [];
    for (const byte of chunk) {
      if (this.telnetState === 'data') { if (byte === 255) this.telnetState = 'iac'; else output.push(byte); }
      else if (this.telnetState === 'iac') {
        if (byte === 255) { output.push(byte); this.telnetState = 'data'; }
        else if ([251, 252, 253, 254].includes(byte)) { this.negotiation = byte; this.telnetState = 'option'; }
        else if (byte === 250) this.telnetState = 'sub'; else this.telnetState = 'data';
      } else if (this.telnetState === 'option') {
        if (this.negotiation === 251) this.socket.write(Buffer.from([255, [0, 1, 3].includes(byte) ? 253 : 254, byte]));
        if (this.negotiation === 253) this.socket.write(Buffer.from([255, [0, 3].includes(byte) ? 251 : 252, byte]));
        this.telnetState = 'data';
      } else if (this.telnetState === 'sub') { if (byte === 255) this.telnetState = 'sub-iac'; }
      else if (this.telnetState === 'sub-iac') this.telnetState = byte === 240 ? 'data' : 'sub';
    }
    const raw = Buffer.from(output).toString('utf8');
    if (raw.includes('\x1b[6n')) this.socket.write('\x1b[24;200R');
    const clean = raw.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[cH]/g, '').replace(/\x08/g, '');
    this.text += clean; this.log.write(clean);
  }
  async waitFor(pattern, start = 0, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.error) throw this.error;
      if (pattern.test(this.text.slice(start))) return this.text.slice(start);
      if (this.closed) throw new Error('The loopback VM serial connection closed.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`Serial timeout waiting for ${pattern}: ${this.text.slice(-700)}`);
  }
  async login() {
    await new Promise((resolve, reject) => { this.socket.once('connect', resolve); this.socket.once('error', reject); });
    this.socket.write('\r');
    await this.waitFor(/Login:|new password>|repeat new password>|\[admin@[^\]]+\]\s*>/i, 0, 60000);
    if (/\[admin@[^\]]+\]\s*>\s*$/.test(this.text)) return;
    if (/password>\s*$/i.test(this.text)) { const start = this.text.length; this.socket.write('\x03'); await this.waitFor(/\[admin@[^\]]+\]\s*>/, start); return; }
    let start = this.text.length; this.socket.write('admin+ct\r');
    await this.waitFor(/Password:/i, start); start = this.text.length; this.socket.write('\r');
    await this.waitFor(/software license\? \[Y\/n\]:|Change your password|\[admin@[^\]]+\]\s*>/i, start);
    if (/software license\? \[Y\/n\]:\s*$/i.test(this.text)) {
      // This only declines the optional license viewer; it does not accept an agreement.
      start = this.text.length; this.socket.write('n\r');
      await this.waitFor(/new password>|\[admin@[^\]]+\]\s*>/i, start);
    }
    if (/new password>\s*$/i.test(this.text)) { start = this.text.length; this.socket.write('\x03'); await this.waitFor(/\[admin@[^\]]+\]\s*>/, start); }
    if (!/\[admin@[^\]]+\]\s*>\s*$/.test(this.text)) throw new Error('Unexpected VM login prompt; stopped without answering it.');
  }
  async command(command, timeoutMs = 30000) {
    const start = this.text.length; this.socket.write(command + '\r');
    return this.waitFor(/\[admin@[^\]]+\][^\r\n]*>\s*$/, start, timeoutMs);
  }
  async close() { this.socket.destroy(); await new Promise(resolve => this.log.end(resolve)); }
}

export function rosString(text) {
  return '"' + text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/\r/g, '\\r').replace(/\n/g, '\\n') + '"';
}

import { RouterOSSerial } from './routeros-serial.mjs';
import path from 'node:path';

// Only the explicitly started loopback CHR QA VM is affected. Never a real router.
const serial = new RouterOSSerial(Number(process.env.RETECH_QA_SERIAL_PORT || 49371), path.resolve('tmp/emulator/guest-reset.serial.txt'));
try {
  await serial.login();
  const start = serial.text.length;
  serial.socket.write('/system reset-configuration no-defaults=yes skip-backup=yes\r');
  await serial.waitFor(/(?:Reset configuration and reboot\?|Dangerous! Reset anyway\?) \[y\/N\]:/i, start);
  serial.socket.write('y\r');
  await new Promise(resolve => setTimeout(resolve, 2000));
  console.log('Reset of the isolated QA guest requested; QEMU -no-reboot should exit. Restart the same QA disk without -ResetDisk.');
} finally { await serial.close(); }

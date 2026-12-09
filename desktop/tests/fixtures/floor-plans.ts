import { deflateSync } from 'node:zlib';

/** Small vector PDF fixture: two distinct, labelled building floor plans.
 * Written directly so the test has no browser, PDF writer or network dependency.
 */
export function twoPageBuildingPdf(): Buffer {
  const streams = [
    'q 1 1 1 rg 0 0 640 480 re f 0.16 0.29 0.48 RG 4 w 32 40 576 380 re S 180 40 m 180 420 l S 32 190 m 180 190 l S 180 250 m 608 250 l S 0.16 0.29 0.48 rg BT /F1 19 Tf 36 450 Td (GROUND FLOOR - 32 m x 22 m) Tj ET BT /F1 13 Tf 48 350 Td (SERVER ROOM) Tj ET BT /F1 13 Tf 48 110 Td (RECEPTION) Tj ET BT /F1 13 Tf 220 350 Td (ADMINISTRATION) Tj ET BT /F1 13 Tf 220 150 Td (MEETING) Tj ET Q',
    'q 1 1 1 rg 0 0 640 480 re f 0.12 0.44 0.65 RG 4 w 32 40 576 380 re S 320 40 m 320 420 l S 32 220 m 320 220 l S 320 160 m 608 160 l S 0.12 0.44 0.65 rg BT /F1 19 Tf 36 450 Td (FIRST FLOOR - 32 m x 22 m) Tj ET BT /F1 13 Tf 48 330 Td (DEVELOPMENT) Tj ET BT /F1 13 Tf 48 120 Td (MEETING) Tj ET BT /F1 13 Tf 350 290 Td (MANAGEMENT) Tj ET BT /F1 13 Tf 350 95 Td (NETWORK ROOM) Tj ET Q',
  ];
  const streamObject = (stream: string) => `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 480] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    streamObject(streams[0]),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 480] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    streamObject(streams[1]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    chunks.push(Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'ascii'));
  }
  const xref = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'ascii'));
  return Buffer.concat(chunks);
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer) {
  const name = Buffer.from(type, 'ascii');
  const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}

/** RGBA image fixture of a floor plan. Its lines are generated as pixel geometry. */
export function buildingFloorPng(): Buffer {
  const width = 320, height = 240;
  const pixels = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1); pixels[row] = 0;
    for (let x = 0; x < width; x++) {
      const wall = ((x >= 18 && x <= 302) && ((y >= 18 && y <= 22) || (y >= 218 && y <= 222)))
        || ((y >= 18 && y <= 222) && ((x >= 18 && x <= 22) || (x >= 298 && x <= 302)))
        || ((x >= 118 && x <= 122) && y >= 18 && y <= 222)
        || ((y >= 118 && y <= 122) && x >= 120 && x <= 302);
      const offset = row + 1 + x * 4;
      pixels[offset] = wall ? 45 : 248;
      pixels[offset + 1] = wall ? 89 : 251;
      pixels[offset + 2] = wall ? 145 : 255;
      pixels[offset + 3] = 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0))]);
}

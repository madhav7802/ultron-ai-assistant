/**
 * Generate real PNG icons for Chrome Extension manifest.
 */
import { writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

function createPNG(size) {
  const width = size, height = size;
  const rawData = Buffer.alloc(height * (1 + width * 4));
  let offset = 0;
  const cx = width / 2, cy = height / 2, r = width * 0.42;

  for (let y = 0; y < height; y++) {
    rawData[offset++] = 0; // filter byte
    for (let x = 0; x < width; x++) {
      const dx = x - cx, dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= r) {
        // Gradient red glow
        const t = dist / r;
        const red = Math.round(239 * (1 - t * 0.2));
        const green = Math.round(68 * (1 - t * 0.5));
        const blue = Math.round(68 * (1 - t * 0.5));
        rawData[offset++] = red;
        rawData[offset++] = green;
        rawData[offset++] = blue;
        rawData[offset++] = 255;
      } else if (dist <= r + 1.5) {
        // Anti-aliased border
        const alpha = Math.round((1 - (dist - r) / 1.5) * 255);
        rawData[offset++] = 220;
        rawData[offset++] = 38;
        rawData[offset++] = 38;
        rawData[offset++] = alpha;
      } else {
        rawData[offset++] = 0;
        rawData[offset++] = 0;
        rawData[offset++] = 0;
        rawData[offset++] = 0;
      }
    }
  }

  const compressed = zlib.deflateSync(rawData);

  function crc32(buf) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typeAndData), 0);
    return Buffer.concat([len, typeAndData, crc]);
  }

  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const sizes = [16, 48, 128];
for (const size of sizes) {
  const path = resolve(outDir, `icon-${size}.png`);
  writeFileSync(path, createPNG(size));
  console.log(`Created ${path}`);
}

console.log('Icon generation complete!');

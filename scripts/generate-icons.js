'use strict';

/*
 * Generates the VUTTA RADIO PWA icons as real PNG files.
 * Pure Node (zlib): draws a dark rounded square, a stylised "V" waveform
 * in the brand gradient, and writes valid PNGs with CRC32 chunks.
 */
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function drawIcon(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const radius = maskable ? 0 : s * 0.2;
  const pad = maskable ? s * 0.18 : s * 0.1;

  function inRoundedRect(x, y, x0, y0, x1, y1, r) {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const cx = Math.max(x0 + r, Math.min(x, x1 - r));
    const cy = Math.max(y0 + r, Math.min(y, y1 - r));
    const dx = x - cx, dy = y - cy;
    if (dx <= 0 && dy <= 0) return true;
    if (x >= x0 + r && x <= x1 - r) return true;
    if (y >= y0 + r && y <= y1 - r) return true;
    return dx * dx + dy * dy <= r * r;
  }

  const bars = 5;
  const barW = (s - pad * 2) / (bars * 2 - 1);
  const heights = [0.45, 0.75, 1.0, 0.75, 0.45];

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const idx = (y * s + x) * 4;
      let r = 0, g = 0, b = 0, a = 0;

      const bg = inRoundedRect(x, y, 0, 0, s - 1, s - 1, radius);
      if (bg) {
        const t = (x + y) / (2 * s);
        r = Math.round(13 + t * 14);
        g = Math.round(17 + t * 18);
        b = Math.round(31 + t * 30);
        a = 255;
      }

      if (bg) {
        for (let i = 0; i < bars; i++) {
          const bx0 = pad + i * barW * 2;
          const bx1 = bx0 + barW;
          const h = heights[i] * (s - pad * 2) * 0.62;
          const cy0 = s / 2 - h / 2;
          const cy1 = s / 2 + h / 2;
          if (x >= bx0 && x <= bx1 && y >= cy0 && y <= cy1) {
            const tt = i / (bars - 1);
            r = Math.round(255 - tt * 0);
            g = Math.round(92 + tt * 87);
            b = Math.round(57 - tt * 10);
            a = 255;
          }
        }
      }
      buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = a;
    }
  }
  return encodePng(s, s, buf);
}

const outDir = path.resolve(__dirname, '..', 'web', 'assets', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, size, opts] of [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['maskable-192.png', 192, { maskable: true }],
  ['maskable-512.png', 512, { maskable: true }]
]) {
  fs.writeFileSync(path.join(outDir, name), drawIcon(size, opts));
  console.log(`wrote ${name} (${size}x${size})`);
}

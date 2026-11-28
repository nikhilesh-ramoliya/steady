#!/usr/bin/env node
// Generates Steady's app icons with no dependencies (node:zlib + node:fs only).
// Draws an indigo rounded square with a white check mark into an RGBA buffer,
// encodes PNG (IHDR/IDAT/IEND + CRC32), and writes icon.svg.
// Usage: node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const BG = [0x4f, 0x46, 0xe5];
const BG2 = [0x63, 0x5b, 0xf0];
const FG = [0xff, 0xff, 0xff];
// Check mark polyline in unit coordinates of the "content box".
const CHECK = [[0.27, 0.53], [0.43, 0.68], [0.74, 0.35]];
const STROKE = 0.095;

// ---------- PNG encoding ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- drawing ----------
function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const cx = ax + t * dx, cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function inRoundedRect(x, y, r) {
  // unit square [0,1]^2 with corner radius r
  const cx = Math.min(Math.max(x, r), 1 - r);
  const cy = Math.min(Math.max(y, r), 1 - r);
  return Math.hypot(x - cx, y - cy) <= r;
}

/**
 * @param size  pixel size
 * @param opts  { radius: corner radius (0 = full bleed), contentScale: scale of the check box, opaque }
 */
function draw(size, { radius = 0.225, contentScale = 1, opaque = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4; // 4×4 supersampling
  const inset = (1 - contentScale) / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bgCov = 0, fgCov = 0, grad = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          const inBg = radius === 0 || inRoundedRect(x, y, radius);
          if (!inBg) continue;
          bgCov++;
          grad += y;
          const ux = (x - inset) / contentScale, uy = (y - inset) / contentScale;
          const d = Math.min(distToSegment(ux, uy, CHECK[0], CHECK[1]), distToSegment(ux, uy, CHECK[1], CHECK[2]));
          if (d <= STROKE / 2) fgCov++;
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      if (bgCov === 0) {
        if (opaque) { buf[i] = BG[0]; buf[i + 1] = BG[1]; buf[i + 2] = BG[2]; buf[i + 3] = 255; }
        continue;
      }
      const t = grad / bgCov; // vertical gradient: lighter at the top
      const bg = BG2.map((c, k) => c + (BG[k] - c) * t);
      const f = fgCov / bgCov;
      const col = bg.map((c, k) => Math.round(c * (1 - f) + FG[k] * f));
      buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2];
      buf[i + 3] = opaque ? 255 : Math.round((bgCov / n) * 255);
    }
  }
  return encodePng(size, size, buf);
}

function svgIcon() {
  const pts = CHECK.map(([x, y]) => `${(x * 512).toFixed(1)},${(y * 512).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#635bf0"/><stop offset="1" stop-color="#4f46e5"/></linearGradient></defs>
  <rect width="512" height="512" rx="115" fill="url(#g)"/>
  <polyline points="${pts}" fill="none" stroke="#fff" stroke-width="${(STROKE * 512).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': draw(192),
  'icon-512.png': draw(512),
  // Maskable: full-bleed opaque background; the check stays inside the central safe zone (20% margin on each side).
  'icon-maskable-512.png': draw(512, { radius: 0, contentScale: 0.64, opaque: true }),
  // Apple touch icon must be opaque; iOS applies its own corner mask.
  'apple-touch-icon-180.png': draw(180, { radius: 0, contentScale: 0.86, opaque: true }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.log(`wrote icons/${name} (${data.length} bytes)`);
}
writeFileSync(join(OUT, 'icon.svg'), svgIcon());
console.log('wrote icons/icon.svg');

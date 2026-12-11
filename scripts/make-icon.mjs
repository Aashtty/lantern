import { writeFile, mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const size = 512, raw = Buffer.alloc(size * (size * 4 + 1));
for (let y = 0; y < size; y++) {
  const row = y * (size * 4 + 1); raw[row] = 0;
  for (let x = 0; x < size; x++) {
    const dx = x - 256, dy = y - 256;
    const cornerX = Math.max(Math.abs(dx) - 170, 0), cornerY = Math.max(Math.abs(dy) - 170, 0);
    const outside = Math.hypot(cornerX, cornerY) - 72;
    const alpha = Math.max(0, Math.min(1, .5 - outside));
    const glow = Math.max(0, 1 - Math.hypot(dx, dy) / 270);
    const angle = Math.atan2(dy, dx), radius = Math.hypot(dx, dy);
    const starEdge = 70 + 46 * Math.cos(4 * angle);
    const star = Math.max(0, Math.min(1, starEdge - radius + .5));
    const sparkle = [[-128,-115,9],[130,-90,7],[108,123,5]].some(([sx,sy,r]) => Math.hypot(dx-sx,dy-sy)<r);
    const base = [13 + glow * 18, 43 + glow * 41, 52 + glow * 35];
    const gold = star || sparkle ? 1 : 0;
    const pixel = row + 1 + x * 4;
    raw[pixel] = Math.round(base[0] * (1-gold) + 255 * gold);
    raw[pixel+1] = Math.round(base[1] * (1-gold) + 205 * gold);
    raw[pixel+2] = Math.round(base[2] * (1-gold) + 143 * gold);
    raw[pixel+3] = Math.round(alpha * 255);
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c=n; for(let i=0;i<8;i++) c=(c&1)?0xedb88320^(c>>>1):c>>>1; return c>>>0; });
function chunk(type, data) { const name=Buffer.from(type), size=Buffer.alloc(4), crc=Buffer.alloc(4); size.writeUInt32BE(data.length); let value=0xffffffff; for(const byte of Buffer.concat([name,data])) value=crcTable[(value^byte)&255]^(value>>>8); crc.writeUInt32BE((value^0xffffffff)>>>0); return Buffer.concat([size,name,data,crc]); }
const header=Buffer.alloc(13); header.writeUInt32BE(size,0); header.writeUInt32BE(size,4); header[8]=8; header[9]=6;
await mkdir('build',{recursive:true});
await writeFile('build/icon.png',Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));

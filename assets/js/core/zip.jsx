/**
 * Minimal zip archives, no dependency. Used for BIM2SIM project packages
 * (project.json plus the source IFC files).
 *
 *   makeZip(files)      [{ name, data: Uint8Array | string }] → Uint8Array (stored, no compression)
 *   zipWriter()         the same, file by file: add(name, data, keep), then end() → parts for a Blob
 *   readZip(bytes)      Uint8Array → Promise<[{ name, data: Uint8Array }]>; reads stored entries,
 *                       and deflated ones where the runtime has DecompressionStream('deflate-raw')
 *   crc32(bytes)        CRC-32 (IEEE), checked on every entry read back
 *
 * No DOM or Three.js here.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Zip archive written file by file. `keep` is what the archive holds for the data, for example a Blob
 * of the same bytes that the browser may keep on disk. Up to 65,535 files and 4 GB.
 */
function zipWriter() {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = [], centrals = [];
  let offset = 0, count = 0;
  return {
    add(fileName, content, keep = null) {
      const name = enc.encode(fileName);
      const data = typeof content === 'string' ? enc.encode(content) : content;
      if (count >= 65535 || offset + data.length > 4.2e9) throw new Error('A zip archive holds at most 65,535 files and 4 GB. Choose a shorter range or a smaller size.');
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true); // UTF-8 names
      lh.setUint16(8, 0, true);      // stored
      lh.setUint16(10, dosTime, true);
      lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      locals.push(new Uint8Array(lh.buffer), name, keep || data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      centrals.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
      count++;
    },
    end() {
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, count, true);
      end.setUint16(10, count, true);
      end.setUint32(12, centrals.reduce((a, b) => a + b.length, 0), true);
      end.setUint32(16, offset, true);
      return [...locals, ...centrals, new Uint8Array(end.buffer)];
    },
  };
}

/** files: [{ name, data: Uint8Array | string }] → Uint8Array of a zip archive. */
function makeZip(files) {
  const zip = zipWriter();
  files.forEach(f => zip.add(f.name, f.data));
  const parts = zip.end();
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  parts.forEach(b => { out.set(b, p); p += b.length; });
  return out;
}

async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read compressed zip entries. Re-export the archive without compression.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read every file in a zip archive. Directory entries are skipped; CRCs are verified. */
async function readZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  // The end-of-central-directory record sits in the last 22 + 65535 bytes.
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip archive (no end-of-central-directory record).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt zip central directory.');
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (dv.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`Corrupt zip entry ${name}.`);
    const start = localOffset + 30 + dv.getUint16(localOffset + 26, true) + dv.getUint16(localOffset + 28, true);
    const raw = u8.subarray(start, start + compSize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`Zip entry ${name} uses unsupported compression method ${method}.`);
    if (crc32(data) !== crc) throw new Error(`Zip entry ${name} failed its CRC check.`);
    out.push({ name, data });
  }
  return out;
}

Object.assign(window, { makeZip, zipWriter, readZip, crc32 });

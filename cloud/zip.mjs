// A .zip of files, as a project's export goes to its owner (MI-9): one archive that opens with a
// double click anywhere; and its files read back, with limits, as an import takes it (MI-41). Deflated, with each file's CRC-32, in the plain format (no ZIP64: an
// export is far under 4 GB). Node's zlib does the work; nothing else is needed.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { HttpError } from '../core/board.mjs';

/** The DOS date and time a .zip keeps for each file. */
function dosTime(date) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** The archive of `files` (a Map of path → string or Buffer), as a Buffer. */
export function zip(files, when = new Date()) {
  const { time, date } = dosTime(when);
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of files) {
    const name = Buffer.from(path, 'utf8');
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    const packed = deflateRawSync(data);
    // A file that deflate does not make smaller goes stored.
    const [method, body] = packed.length < data.length ? [8, packed] : [0, data];
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    // Bit 11: the name is UTF-8.
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** A path inside a .zip: relative, staying inside it, and nothing a file system reads otherwise. */
const insidePath = (name) =>
  name.length > 0 &&
  name.length <= 500 &&
  !/[\\\u0000]/.test(name) &&
  !name.startsWith('/') &&
  !/^[A-Za-z]:/.test(name) &&
  name.split('/').every((part, i, all) => part !== '..' && part !== '.' && (part !== '' || i === all.length - 1));

/**
 * The files of a .zip, by their paths (MI-41): at most `files` of them, `bytes` in all once
 * unpacked and `file` each (zip_too_large), their paths inside it, each whole by its CRC-32, none
 * encrypted, none twice (invalid_zip). Its folders are left out. A file inflated past its stated
 * size is refused as it is read, so that a small archive cannot fill the memory.
 */
export function unzip(buffer, { files: maxFiles = 20_000, bytes: maxBytes = 200 * 1024 * 1024, file: maxFile = 20 * 1024 * 1024 } = {}) {
  const bad = (why) => new HttpError(400, 'invalid_zip', { why });
  // The end of its directory: its last 22 bytes, or before a comment of up to 64 kB.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw bad('not a .zip');
  const count = buffer.readUInt16LE(end + 10);
  const start = buffer.readUInt32LE(end + 16);
  if (count > maxFiles) throw new HttpError(413, 'zip_too_large', { files: count, most: maxFiles });
  const out = new Map();
  let total = 0;
  let at = start;
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > end || buffer.readUInt32LE(at) !== 0x02014b50) throw bad('its directory');
    const flags = buffer.readUInt16LE(at + 8);
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const packed = buffer.readUInt32LE(at + 20);
    const length = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const offset = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
    if (flags & 1) throw bad('an encrypted file');
    if (!insidePath(name)) throw bad(`a path outside it: ${name.slice(0, 100)}`);
    if (name.endsWith('/')) continue;
    if (length > maxFile) throw new HttpError(413, 'zip_too_large', { file: name, most: maxFile });
    total += length;
    if (total > maxBytes) throw new HttpError(413, 'zip_too_large', { bytes: total, most: maxBytes });
    if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) throw bad(`a file: ${name}`);
    const from = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const body = buffer.subarray(from, from + packed);
    if (body.length !== packed) throw bad(`a file: ${name}`);
    let data;
    if (method === 0) data = body;
    else if (method === 8) {
      try {
        data = inflateRawSync(body, { maxOutputLength: Math.max(length, 1) });
      } catch {
        throw bad(`a file: ${name}`);
      }
    } else throw bad(`a file packed another way: ${name}`);
    if (data.length !== length || crc32(data) !== crc) throw bad(`a file: ${name}`);
    if (out.has(name)) throw bad(`a path twice: ${name}`);
    out.set(name, data);
  }
  return out;
}

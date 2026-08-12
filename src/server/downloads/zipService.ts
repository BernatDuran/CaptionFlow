import { deflateRawSync } from "node:zlib";
import { AppError } from "../types";

export type ZipEntryInput = {
  name: string;
  content?: string | Buffer;
  date?: Date;
  directory?: boolean;
};

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});

export function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizeZipEntryName(value: string, directory: boolean) {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  if (!segments.length || segments.some((segment) => segment === "." || segment === "..")) {
    throw new AppError("VALIDATION_ERROR", "Se ha intentado generar una ruta ZIP no válida.", 400);
  }
  return `${segments.join("/")}${directory ? "/" : ""}`;
}

function dosDateTime(date: Date) {
  const safeDate = date.getFullYear() < 1980 ? new Date(1980, 0, 1) : date;
  const time = (safeDate.getHours() << 11) | (safeDate.getMinutes() << 5) | Math.floor(safeDate.getSeconds() / 2);
  const day = safeDate.getDate();
  const month = safeDate.getMonth() + 1;
  const year = safeDate.getFullYear() - 1980;
  return { date: (year << 9) | (month << 5) | day, time };
}

export function createZipBuffer(entries: ZipEntryInput[], generatedAt = new Date()) {
  if (entries.length > 65_535) {
    throw new AppError("VALIDATION_ERROR", "La selección contiene demasiados archivos para un único ZIP.", 400);
  }

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  const seenNames = new Set<string>();
  let localOffset = 0;

  for (const entry of entries) {
    const directory = Boolean(entry.directory);
    const name = normalizeZipEntryName(entry.name, directory);
    const collisionKey = name.toLocaleLowerCase("en");
    if (seenNames.has(collisionKey)) {
      throw new AppError("VALIDATION_ERROR", `Nombre duplicado dentro del ZIP: ${name}`, 400);
    }
    seenNames.add(collisionKey);

    const nameBuffer = Buffer.from(name, "utf8");
    if (nameBuffer.length > 65_535) throw new AppError("VALIDATION_ERROR", "Uno de los nombres de archivo es demasiado largo.", 400);
    const original = directory ? Buffer.alloc(0) : Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content || "", "utf8");
    const method = directory || original.length === 0 ? 0 : 8;
    const compressed = method === 8 ? deflateRawSync(original) : original;
    if (original.length > 0xffffffff || compressed.length > 0xffffffff || localOffset > 0xffffffff) {
      throw new AppError("VALIDATION_ERROR", "La descarga supera el tamaño ZIP admitido.", 400);
    }
    const checksum = crc32(original);
    const timestamp = dosDateTime(entry.date || generatedAt);
    const flags = 0x0800;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(timestamp.time, 10);
    localHeader.writeUInt16LE(timestamp.date, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(original.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(timestamp.time, 12);
    centralHeader.writeUInt16LE(timestamp.date, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(original.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(directory ? 0x10 : 0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralParts.push(centralHeader, nameBuffer);

    localOffset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

import { access, mkdir, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { deflateSync } from "node:zlib";

const sizes = [16, 48, 128];
const directory = "public/icons";

function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, "ascii");
  const body = Buffer.concat([header, data]);
  let crc = 0xffffffff;
  for (const byte of body.subarray(4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  const footer = Buffer.alloc(4);
  footer.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([body, footer]);
}

function png(size) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const index = row + 1 + x * 4;
      rows[index] = 58;
      rows[index + 1] = 76;
      rows[index + 2] = 49;
      rows[index + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

await mkdir(directory, { recursive: true });
for (const size of sizes) {
  const path = `${directory}/icon-${size}.png`;
  try {
    await access(path, constants.F_OK);
  } catch {
    await writeFile(path, png(size));
    console.info(`Icono placeholder creado: ${path}`);
  }
}

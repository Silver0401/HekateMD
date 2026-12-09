// Genera los PNG de la extensión desde public/icons/echomd.svg (se corre a mano al cambiar el logo).
// 128: arte de 96 px con 16 px de margen transparente (guía de la Chrome Web Store); 16/32/48: a sangre.
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const svg = await readFile("public/icons/echomd.svg", "utf8");
const outputs = [
  ["public/icons/icon-16.png", 16, 16],
  ["public/icons/icon-32.png", 32, 32],
  ["public/icons/icon-48.png", 48, 48],
  ["public/icons/icon-128.png", 128, 96],
  ...process.argv.slice(2).map((path) => [path, 128, 96])
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [path, canvas, art] of outputs) {
  await page.setViewportSize({ width: canvas, height: canvas });
  const inner = svg.replace("<svg ", `<svg width="${art}" height="${art}" `);
  await page.setContent(`<html><body style="margin:0;background:transparent;display:grid;place-items:center;width:${canvas}px;height:${canvas}px">${inner}</body></html>`);
  await writeFile(path, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: canvas, height: canvas } }));
  console.info(`${path} (${canvas}px)`);
}
await browser.close();

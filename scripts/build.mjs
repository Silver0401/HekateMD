import { cp, mkdir, rm } from "node:fs/promises";
import { context } from "esbuild";

const watch = process.argv.includes("--watch");

await rm("dist", { force: true, recursive: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });

const build = await context({
  bundle: true,
  entryNames: "[dir]/[name]",
  entryPoints: [
    "src/background/index.ts",
    "src/content/index.ts",
    "src/clinic/index.ts",
    "src/options/index.ts",
    "src/popup/index.ts"
  ],
  format: "iife",
  logLevel: "info",
  outbase: "src",
  outdir: "dist",
  sourcemap: watch,
  target: "chrome120"
});

if (watch) {
  await build.watch();
  console.info("HEKATE observa cambios TypeScript. Reinicia para copiar archivos estáticos.");
} else {
  await build.rebuild();
  await build.dispose();
}

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { context } from "esbuild";
import "./create-placeholder-icons.mjs";

const watch = process.argv.includes("--watch");
const store = process.argv.includes("--store");

if (watch && store) throw new Error("El build de tienda no admite --watch.");

await rm("dist", { force: true, recursive: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });

if (store) {
  const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"));
  const { version } = JSON.parse(await readFile("package.json", "utf8"));

  delete manifest.key;
  manifest.version = version;
  manifest.host_permissions = [
    "https://cronos-backend-production.up.railway.app/*",
    "https://script.google.com/*",
    "https://script.googleusercontent.com/*"
  ];
  manifest.externally_connectable = { matches: ["https://www.cronosmd.com/*"] };

  await writeFile("dist/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);

  // La tienda solo tiene permiso para producción: desarrollo y localhost fallarían.
  const optionsPath = "dist/options/index.html";
  const optionsHtml = await readFile(optionsPath, "utf8");
  const environmentSelect = /<select name="environment">[\s\S]*?<\/select>/;
  if (!environmentSelect.test(optionsHtml)) throw new Error("No se encontró el selector de backend en options/index.html.");
  await writeFile(
    optionsPath,
    optionsHtml.replace(environmentSelect, '<select name="environment"><option value="production" selected>Cronos producción</option></select>')
  );
}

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

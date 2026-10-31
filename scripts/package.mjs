import { mkdir, readFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const store = process.argv.includes("--store");
const outputDirectory = "release";
const output = `hekate${store ? "-store" : ""}-${version}.zip`;

await mkdir(outputDirectory, { recursive: true });
await rm(`${outputDirectory}/${output}`, { force: true });

const result = spawnSync("zip", ["-q", "-r", "-X", `../${outputDirectory}/${output}`, "."], {
  cwd: "dist",
  stdio: "inherit"
});

if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`zip terminó con código ${result.status}.`);
console.info(`Paquete creado en ${outputDirectory}/${output}`);

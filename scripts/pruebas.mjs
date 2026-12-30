/**
 * PRUEBAS AUTOMÁTICAS DE CONTROL — `npm test`
 *
 * Toma cada `pruebas/*.test.ts`, la empaqueta con esbuild (que ya está en el proyecto: no se instala nada) y la corre
 * con el probador que trae Node (`node --test`). No toca la base, no abre la app, no cambia nada: solo verifica que las
 * reglas que ya funcionan sigan dando lo mismo con los casos reales guardados en `pruebas/datos/`.
 *
 * Si una prueba falla, sale con error: así GitHub avisa ANTES de pasar un cambio a producción.
 */
import { build } from "esbuild";
import { readdirSync, rmSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const raiz = resolve(import.meta.dirname, "..");
const dir = join(raiz, "pruebas");
const out = join(raiz, ".pruebas-out");
const archivos = readdirSync(dir).filter((f) => f.endsWith(".test.ts"));
if (!archivos.length) { console.log("No hay pruebas."); process.exit(0) }

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: archivos.map((f) => join(dir, f)),
  outdir: out, outExtension: { ".js": ".mjs" },
  bundle: true, platform: "node", format: "esm", target: "node20",
  packages: "external", tsconfig: join(raiz, "tsconfig.json"), logLevel: "warning",
});
const r = spawnSync(process.execPath, ["--test", ...archivos.map((f) => join(out, f.replace(/\.ts$/, ".mjs")))], { stdio: "inherit", cwd: raiz, env: { ...process.env, TZ: "America/Bogota" } });
process.exit(r.status ?? 1);

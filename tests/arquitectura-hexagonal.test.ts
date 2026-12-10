import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

function listarArchivosTs(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return listarArchivosTs(full);
    return full.endsWith(".ts") ? [full] : [];
  });
}

function extraerImportaciones(archivo: string): string[] {
  const codigo = readFileSync(archivo, "utf8");
  return [
    ...codigo.matchAll(/(?:import|export)[^'"]*?from\s+["']([^"']+)["']|import\(["']([^"']+)["']\)/g),
  ].map((m) => m[1] ?? m[2]);
}

function rutaRelativaSrc(archivo: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const sinJs = spec.replace(/\.js$/, ".ts");
  const destino = path.resolve(path.dirname(archivo), sinJs);
  return path.relative(SRC, destino).split(path.sep).join("/");
}

describe("Arquitectura Hexagonal (Puertos y Adaptadores): verificación de dependencias", () => {
  it("contiene la estructura mínima requerida (domain, application/ports, application/use-cases, adapters/in, adapters/out, bootstrap)", () => {
    const carpetasRequeridas = [
      "domain",
      "application/ports/in",
      "application/ports/out",
      "application/use-cases",
      "adapters/in",
      "adapters/out",
      "bootstrap",
    ];
    for (const carpeta of carpetasRequeridas) {
      const archivos = listarArchivosTs(path.join(SRC, carpeta));
      expect(archivos.length, `Carpeta vacía o inexistente: src/${carpeta}`).toBeGreaterThan(0);
    }
  });

  it("domain es puro: no depende de application, adapters, bootstrap ni frameworks externos", () => {
    for (const archivo of listarArchivosTs(path.join(SRC, "domain"))) {
      for (const spec of extraerImportaciones(archivo)) {
        const rel = rutaRelativaSrc(archivo, spec);
        expect(rel, `${archivo} importa paquete externo ${spec}`).not.toBeNull();
        expect(rel, `${archivo} importa fuera de domain: ${rel}`).toMatch(/^domain\//);
      }
    }
  });

  it("application no depende de adapters, bootstrap ni Express", () => {
    for (const archivo of listarArchivosTs(path.join(SRC, "application"))) {
      for (const spec of extraerImportaciones(archivo)) {
        expect(spec, `${archivo} importa Express`).not.toBe("express");
        const rel = rutaRelativaSrc(archivo, spec);
        if (rel === null) continue;
        expect(rel, `${archivo} no debe importar adapters ni bootstrap (${rel})`).toMatch(
          /^(domain|application)\//,
        );
      }
    }
  });

  it("adapters/in depende únicamente de puertos de entrada, errores y dominio (nunca de use-cases ni adapters/out)", () => {
    for (const archivo of listarArchivosTs(path.join(SRC, "adapters/in"))) {
      for (const spec of extraerImportaciones(archivo)) {
        const rel = rutaRelativaSrc(archivo, spec);
        if (rel === null) continue; // express
        expect(rel, `${archivo} no debe importar use-cases`).not.toMatch(/^application\/use-cases\//);
        expect(rel, `${archivo} no debe importar adapters/out`).not.toMatch(/^adapters\/out\//);
        expect(rel, `${archivo} no debe importar bootstrap`).not.toMatch(/^bootstrap\//);
      }
    }
  });

  it("adapters/out depende únicamente de puertos de salida, dominio o su propia subcarpeta (nunca de adapters/in, use-cases ni Express)", () => {
    for (const archivo of listarArchivosTs(path.join(SRC, "adapters/out"))) {
      for (const spec of extraerImportaciones(archivo)) {
        expect(spec, `${archivo} importa Express`).not.toBe("express");
        const rel = rutaRelativaSrc(archivo, spec);
        if (rel === null) continue; // node:crypto, etc.
        expect(rel, `${archivo} no debe importar adapters/in`).not.toMatch(/^adapters\/in\//);
        expect(rel, `${archivo} no debe importar use-cases`).not.toMatch(/^application\/use-cases\//);
        expect(rel, `${archivo} no debe importar bootstrap`).not.toMatch(/^bootstrap\//);
      }
    }
  });
});

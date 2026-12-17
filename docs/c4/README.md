# Vistas C4 · Restosistem · TypeScript

Las cuatro vistas C4 describen la arquitectura real de **Restosistem** (gestión de restaurante en red local LAN: pedidos en salón y a domicilio, tablero de cocina, control de inventario por recetas, cobro transaccional y entregas), alineadas con los drivers `F-01`..`F-03`, `R-01`..`R-03` y `QA-01`..`QA-05`.

| Nivel | Contenido | Imagen | Fuente |
|---|---|---|---|
| 1 · Contexto | Roles del restaurante (Mesero, Cocina, Cajero/Admin, Repartidor) y Restosistem en LAN. | [SVG](01-contexto.svg) · [PNG](01-contexto.png) | [`01-contexto.dot`](01-contexto.dot) |
| 2 · Contenedores | Interfaz Web estática (`public/`), API Node.js/TypeScript/Express (`src/`) y PostgreSQL local. | [SVG](02-contenedores.svg) · [PNG](02-contenedores.png) | [`02-contenedores.dot`](02-contenedores.dot) |
| 3 · Componentes | Colaboración dentro de la API: Presentación, servicios (`CU-01`..`CU-04` + Catálogo), Dominio y Persistencia. | [SVG](03-componentes.svg) · [PNG](03-componentes.png) | [`03-componentes.dot`](03-componentes.dot) |
| 4 · Código | Estructura y dependencias reales del flujo de Cobro e Inventario (`CU-03` / `QA-04`). | [SVG](04-codigo.svg) · [PNG](04-codigo.png) | [`04-codigo.dot`](04-codigo.dot) |

## Relación con el código

La arquitectura en `main` sigue un monolito en capas con dependencias descendentes verificadas automáticamente en [`tests/arquitectura-capas.test.ts`](../../tests/arquitectura-capas.test.ts):

- [`src/app.ts`](../../src/app.ts) es la raíz de composición donde se instancian y conectan `PgUnidadDeTrabajo`, los servicios de aplicación y los controladores HTTP.
- [`src/presentation/`](../../src/presentation/routes/index.ts) define rutas `/api/*`, validación con Zod (`schemas.ts`), controladores y mapeo de errores de dominio a HTTP (`400`, `402`, `404`, `409`).
- [`src/application/`](../../src/application/cobro.service.ts) implementa los casos de uso (`CatalogoService`, `PedidosService`, `PreparacionService`, `CobroService`, `EntregasService`) coordinando transacciones mediante `UnidadDeTrabajo`.
- [`src/domain/`](../../src/domain/reglas.ts) concentra las entidades, errores de negocio y reglas puras (`TRANSICIONES_PEDIDO`, `TRANSICIONES_ENTREGA`, `evaluarStock`, `evaluarPago`) sin dependencias externas.
- [`src/persistence/`](../../src/persistence/unit-of-work.ts) encapsula el pool de PostgreSQL, `PgUnidadDeTrabajo` (`BEGIN/COMMIT/ROLLBACK`), migraciones SQL y los 8 repositorios explícitos.

> **Evolución arquitectónica:** El diseño propuesto para refinar el módulo de cobro e inventario hacia Puertos y Adaptadores con Unidad de Trabajo acotada se documenta en [`docs/add/iteracion-1.md`](../add/iteracion-1.md) y [`docs/adr/ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md`](../adr/ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md).

## Editar y regenerar las vistas

Los archivos `.dot` son las fuentes editables de Graphviz. Tras modificar cualquiera de ellos, ejecuta desde esta carpeta en PowerShell:

```powershell
.\generar-vistas.ps1
```

El script genera automáticamente las versiones `.svg` y `.png` de todas las vistas. También puedes exportar una vista individual con Graphviz:

```powershell
dot -Tsvg 03-componentes.dot -o 03-componentes.svg
dot -Tpng 03-componentes.dot -o 03-componentes.png
```

# ADR-001: Control de concurrencia y atomicidad en cobro y descuento de inventario con bloqueo pesimista ordenado e invariantes en base de datos

- **Estado:** Aceptada
- **Fecha:** 2026-12-17
- **Responsables:** `jeremyjacc`
- **Iteración ADD relacionada:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) (secciones 2, 4, 5 y 6)
- **Módulo(s) relacionado(s):** `CobroInventario` (`MotorDescuentoReceta`, `AdaptadorPgCobroInventario`), `Pedidos` (coordinación sobre `inventario`)
- **Drivers relacionados:** `QA-04` (primario), `F-01`, `R-01`, `R-02`

---

## 1. Contexto

### Problema que requiere una decisión

En horas pico del restaurante, caja puede enviar dos peticiones de cobro al mismo tiempo (`POST /api/pedidos/{id}/pagos`) para un mismo pedido (por ejemplo, doble clic en pantalla táctil o un reintento si la red local se demora) o cobrar en paralelo dos pedidos distintos cuyos platos comparten los últimos ingredientes disponibles. A la vez, los meseros siguen registrando nuevos pedidos en `CU-01`.

Necesitamos decidir **cómo controlar la concurrencia y garantizar atomicidad** durante el cobro y el descuento de ingredientes dentro del módulo `CobroInventario`, evitando cobros aprobados duplicados, existencias en negativo, descuentos a medias o interbloqueos (*deadlocks*).

### Drivers y restricciones

- **`QA-04` (Integridad de datos y consistencia transaccional bajo concurrencia):** exige `0` cobros aprobados duplicados por pedido, `0` saldos negativos (`inventario.cantidad >= 0`), `100 %` de rollback si falta stock o el pago es denegado, y `0` *deadlocks*.
- **`F-01` (Control exacto de inventario y ventas) y `R-01` (Receta obligatoria):** el descuento debe coincidir exactamente con `recetas.cantidad × pedido_items.cantidad` y dejar rastro en `movimientos_inventario` solo cuando el pago fue aprobado.
- **`R-02` (Operación en red local LAN):** todo corre dentro del restaurante (Node.js + PostgreSQL local), sin depender de servicios externos ni coordinadores distribuidos.
- **Supuesto operativo:** hasta 30 mesas activas en hora pico (`P-04` en [`docs/bitacora.md`](../bitacora.md)), donde importa más la exactitud en caja que procesar miles de cobros por segundo.

### Consecuencia de no decidir

Si no se fija una regla clara de bloqueo y atomicidad para `CobroInventario`, dos transacciones simultáneas podrían actualizar ingredientes en distinto orden y provocar *deadlocks* (`SQLSTATE 40P01`), o dejar la validación solo en la aplicación, donde una carrera real o una segunda instancia del servidor rompería `QA-04`.

---

## 2. Alternativas consideradas

| Alternativa | Cómo funcionaría | Ventajas respecto a los drivers | Costos, riesgos o límites |
|---|---|---|---|
| **A. Bloqueo pesimista ordenado en PostgreSQL + restricciones declarativas en BD** | `registrarCobro` abre una transacción ACID (`BEGIN`), bloquea la fila del pedido (`SELECT ... FOR UPDATE`), bloquea las filas de `inventario` en orden ascendente de `ingrediente_id` (`FOR UPDATE`), ejecuta `UPDATE inventario ... WHERE cantidad >= $2` y registra movimiento y pago. PostgreSQL respalda las reglas con `CHECK (cantidad >= 0)` y el índice único parcial `pagos_un_aprobado_por_pedido`. | Cumple `QA-04` de forma estricta (`0` duplicados, `0` saldos negativos, rollback total); el orden ascendente por `ingrediente_id` evita *deadlocks*; cumple `R-02` sin agregar software extra y sigue funcionando aunque corran varios procesos Node.js contra la misma BD. | Genera una espera corta por bloqueo de fila cuando dos cobros coinciden en el mismo ingrediente; exige respetar siempre el mismo orden de bloqueo en cualquier flujo que toque `inventario`. |
| **B. Control de concurrencia optimista (columna `version` + reintentos en aplicación)** | Se leen pedido e inventario junto a una columna `version` y se actualiza con `WHERE version = $v`; si `rowCount === 0`, se revierte y la aplicación reintenta hasta `N` veces con una espera breve. | No mantiene bloqueos de fila abiertos durante lecturas largas y rinde bien cuando casi nunca chocan dos escrituras. | En un restaurante varios platos comparten ingredientes básicos (carne, pan, arroz), así que en hora pico habría muchos conflictos y reintentos seguidos; además complica `CobroTransaccionalUseCase` con lógica de reintentos y vuelve menos predecible la respuesta en caja (`QA-04`, `F-01`). |
| **C. Cola o *mutex* en memoria dentro del proceso Node.js** | Un coordinador en memoria dentro de Express encola los cobros de a uno antes de llegar a PostgreSQL. | Fácil de escribir y no requiere `FOR UPDATE` mientras exista un único proceso corriendo. | Deja de proteger si se levantan dos instancias de Node.js o si entra un proceso administrativo directo a PostgreSQL; además frena innecesariamente cobros de pedidos que ni siquiera comparten ingredientes y ata la seguridad de los datos a la memoria del proceso. |

---

## 3. Decisión

**Se decide:** Usar la **Alternativa A: bloqueo pesimista ordenado en PostgreSQL (`SELECT ... FOR UPDATE` primero sobre `pedidos` y luego sobre `inventario` ordenado por `ingrediente_id ASC`) dentro de una sola transacción ACID, reforzado con `CHECK (cantidad >= 0)` y el índice único parcial `pagos_un_aprobado_por_pedido`.**

**Justificación:** Es la opción que mejor cubre `QA-04`, `F-01` y `R-01` con la infraestructura local que ya tiene el restaurante (`R-02`). No depende de la memoria volátil de Node.js ni de ciclos de reintento, y deja a PostgreSQL como respaldo final ante cualquier error de código futuro. Bloquear siempre en orden ascendente de `ingrediente_id` evita *deadlocks* cuando dos pedidos comparten ingredientes. El costo que aceptamos —una espera breve de milisegundos si dos cobros coinciden en un mismo ingrediente— es totalmente razonable para un local de hasta 30 mesas donde no podemos arriesgar un descuadre de caja o bodega.

---

## 4. Consecuencias

### Positivas

- Garantiza transacciones todo-o-nada en `CU-03` (`QA-04`, `F-01`): pago aprobado, descuento de inventario, movimientos de consumo y cierre del pedido se confirman juntos o se revierten completos.
- Elimina el riesgo de *deadlocks* entre cobros concurrentes al imponer el orden fijo `pedidos` → `inventario (ingrediente_id ASC)`.
- Mantiene respaldo en base de datos (`CHECK` y `UNIQUE` parcial) independiente de la capa de aplicación.
- **Hecho en el repo actual:** consolida lo que ya existe en [`001_esquema_inicial.sql`](../../src/persistence/database/migrations/001_esquema_inicial.sql) e [`inventario.repository.ts`](../../src/persistence/repositories/inventario.repository.ts), haciendo explícito el bloqueo ordenado también al cobrar (`CU-03`), no solo al registrar pedidos (`CU-01`).

### Costos o consecuencias negativas

- Si dos cobros simultáneos usan el mismo ingrediente, el segundo espera unos milisegundos a que el primero haga `COMMIT` o `ROLLBACK`.
- Obliga a que las transacciones de cobro sean cortas: nunca se debe meter una llamada HTTP externa dentro de `PuertoTransaccionCobro`.
- El adaptador PostgreSQL tiene que mapear códigos SQL (`23505`, `23514`, `40P01`) a errores claros de dominio.

### Riesgos y mitigaciones

| Riesgo | Mitigación / responsable |
|---|---|
| Aparición de un *deadlock* si otro flujo bloquea `inventario` antes que `pedidos` o sin `ORDER BY ingrediente_id` | Aplicar la regla `R-M2` (`iteracion-1.md`) y centralizar todo bloqueo de inventario en `AdaptadorPgCobroInventario` con `ORDER BY ingrediente_id ASC`; responsable: desarrollador de `CobroInventario`. |
| Transacciones lentas si más adelante se conecta una pasarela bancaria real o el SRI | Mantener la autorización externa fuera de `PuertoTransaccionCobro` y revisar esta ADR si se incorpora pasarela real; responsable: equipo de arquitectura. |
| Conexión colgada que retenga bloqueos por caída de un cliente en la LAN | Configurar `statement_timeout` y `lock_timeout` en el pool de PostgreSQL (p. ej. `5000 ms`) para cortar transacciones trabadas; responsable: responsable de persistencia. |

---

## 5. Verificación y condiciones para revisar la decisión

- **Evidencia para comprobarla:**
  1. Pruebas concurrentes contra PostgreSQL real en [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts): dos cobros simultáneos del mismo pedido (`Promise.all`), dos pedidos compitiendo por el último pan disponible y rollback completo ante merma previa.
  2. Agregar una prueba concurrente cruzada de dos pedidos con ingredientes compartidos en orden inverso (`[A, B]` y `[B, A]`) para confirmar `0` errores `40P01`.
  3. Benchmark en LAN con 30 mesas simuladas (`P-04`).
- **Resultado esperado:**
  - `0` cobros aprobados duplicados (`[201, 409]` al cobrar dos veces el mismo pedido a la vez).
  - `0` saldos negativos en `inventario`.
  - `100 %` de rollback ante `409 INVENTARIO_INCONSISTENTE` y `0` descuentos ante `402 PAGO_DENEGADO`.
  - `0` *deadlocks* y confirmación p95 menor a 500 ms bajo 30 mesas (**supuesto objetivo**).
- **Se revisará esta ADR si:**
  - El restaurante escala a varias sucursales o la contención de bloqueos sube el tiempo p95 de cobro por encima de 1 segundo.
  - Se agrega una pasarela de pagos en línea o facturación electrónica SRI dentro del flujo de cobro.

---

## 6. Trazabilidad y referencias

- **Driver(s):** `QA-04`, `F-01`, `R-01`, `R-02` — en [`README.md`](../../README.md) y [`docs/bitacora.md`](../bitacora.md).
- **Sección de la iteración ADD:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) — Secciones 2, 4, 5 (`MotorDescuentoReceta`, `AdaptadorPgCobroInventario`) y 6 (regla `R-M2`).
- **Archivos/código afectados o previstos:**
  - Actuales en `main`: [`src/application/cobro.service.ts`](../../src/application/cobro.service.ts), [`src/persistence/repositories/inventario.repository.ts`](../../src/persistence/repositories/inventario.repository.ts), [`src/persistence/repositories/pedido.repository.ts`](../../src/persistence/repositories/pedido.repository.ts), [`src/persistence/database/migrations/001_esquema_inicial.sql`](../../src/persistence/database/migrations/001_esquema_inicial.sql), [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts).
  - Previstos (propuesta ADD): `MotorDescuentoReceta` y `AdaptadorPgCobroInventario` dentro de `CobroInventario`.
- **Fuentes consultadas:**
  - Bass, L., Clements, P., & Kazman, R. *Software Architecture in Practice*.
  - Documentación oficial de PostgreSQL (*Explicit Locking — `FOR UPDATE`* y *Transaction Isolation*).
  - ISO/IEC 25010 (Fiabilidad / Integridad de datos).

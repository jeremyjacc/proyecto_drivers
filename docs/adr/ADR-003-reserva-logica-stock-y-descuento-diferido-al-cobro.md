# ADR-003: Reserva lógica dinámica de stock comprometido y descuento físico diferido al cobro aprobado

- **Estado:** Aceptada
- **Fecha:** 2026-12-17
- **Responsables:** `jeremyjacc`
- **Iteración ADD relacionada:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) (secciones 2, 4, 5 y 6)
- **Módulo(s) relacionado(s):** `CobroInventario` (`MotorDescuentoReceta`, `PoliticaCierrePostCobro`), en coordinación con `Pedidos` (`CU-01`) y `Entregas` (`CU-04`)
- **Drivers relacionados:** `QA-04` (primario), `F-01`, `R-01`, `F-03` (`CU-01`, `CU-03`, `CU-04`)

---

## 1. Contexto

### Problema que requiere una decisión

A lo largo de su ciclo de vida, un pedido en Restosistem afecta al inventario en distintos momentos:
1. Cuando el mesero toma el pedido (`CU-01`), el sistema debe rechazar los platos cuyos ingredientes no alcancen (`R-01`).
2. Mientras el pedido sigue `ENVIADO`, se pueden cambiar sus platos o cancelarlo antes de que cocina empiece (`CU-02` alterno).
3. Al momento de cobrar (`CU-03`), si el pago sale denegado (`402 PAGO_DENEGADO`), la regla exige **no descontar inventario** y dejar la orden `PENDIENTE_PAGO`.
4. En domicilios (`CU-04`, `F-03`), el repartidor puede marcar el pedido como entregado (`CERRADO`) antes de que caja registre el cobro, o marcarlo `DEVUELTO` si no encontró al cliente (caso documentado en `INC-07` de [`docs/bitacora.md`](../bitacora.md)).

Tenemos que decidir **cuándo se descuenta físicamente el inventario y cómo se controla el stock comprometido mientras el pedido sigue sin pagarse**, de forma que `Pedidos`, `CobroInventario` y `Entregas` no se contradigan.

### Drivers y restricciones

- **`QA-04` (Integridad de datos y consistencia transaccional):** cero saldos negativos, rollback limpio si falla el pago o el stock, y trazabilidad exacta en `movimientos_inventario`.
- **`F-01` (Control exacto de inventario y ventas) y `R-01` (Receta obligatoria):** el descuento real de bodega ocurre al aprobar el cobro (`CU-03`), pero en `CU-01` no se puede vender dos veces el mismo ingrediente.
- **`F-03` (Entregas a domicilio — `CU-04`):** un domicilio ya entregado (`CERRADO`) que aún esté `PENDIENTE_PAGO` debe seguir reservando sus ingredientes hasta cobrarse; en cambio, si pasa a `DEVUELTO` o `CANCELADO`, ese stock debe volver a quedar libre sin ensuciar los consumos reales.

### Consecuencia de no decidir

Sin una regla única sobre reserva vs. descuento físico, aparecen problemas rápidos: o varios meseros venden platos usando los mismos ingredientes antes de cobrar, o cada cancelación y pago denegado obliga a hacer reversiones manuales que pueden dejar el stock descuadrado (`F-01`, `QA-04`).

---

## 2. Alternativas consideradas

| Alternativa | Cómo funcionaría | Ventajas respecto a los drivers | Costos, riesgos o límites |
|---|---|---|---|
| **A. Reserva lógica dinámica (`CTE_DISPONIBLE`) y descuento físico atómico al cobrar (`CU-03`)** | En `CU-01` (al crear o modificar un pedido) se calcula al vuelo el stock comprometido sumando los ingredientes de pedidos abiertos sin pagar (`estado IN ('ENVIADO','EN_PREPARACION','LISTO','CERRADO') AND pago_estado = 'PENDIENTE_PAGO'`), bloqueando `inventario` con `FOR UPDATE`. El `UPDATE inventario` y el `INSERT` en `movimientos_inventario ('CONSUMO')` solo se ejecutan en `CU-03` cuando el pago se aprueba. | Respeta al pie de la letra `CU-03` (un pago denegado nunca toca `inventario` ni `movimientos_inventario`); cancelar o devolver libera el stock automáticamente sin reversiones; cubre el caso de domicilio entregado sin pagar (`INC-07`) sin duplicar estado. | Si ocurre una merma física externa entre `CU-01` y `CU-03`, recién se detecta al cobrar (`409 INVENTARIO_INCONSISTENTE`); la consulta `CTE_DISPONIBLE` suma un `JOIN` sobre pedidos pendientes en cada lectura de disponibilidad. |
| **B. Descuento físico inmediato al registrar el pedido (`CU-01`) con compensaciones al cancelar/modificar** | Apenas se crea el pedido en `CU-01` se resta `inventario.cantidad` y se guarda un `CONSUMO`. Si el pedido se edita, cancela o devuelve, se hacen `UPDATE` de reposición y movimientos inversos. | El número físico en `inventario` baja desde el instante en que se toma el pedido y `CU-03` solo registra el pago. | Contradice la definición de `CU-03` (donde el descuento ocurre en la transacción del cobro y un pago denegado no descuenta); llena `movimientos_inventario` con consumos y reversiones por simples cambios en `ENVIADO`; cualquier fallo en una compensación deja stock perdido (`QA-04`). |
| **C. Tabla dedicada `reservas_stock` con ciclo de vida propio** | Se crea una tabla `reservas_stock (pedido_id, ingrediente_id, cantidad, estado)` que se inserta, edita o cierra en cada paso de `CU-01`, `CU-02`, `CU-03` y `CU-04`. | Permite leer stock reservado sin agrupar `pedido_items` cada vez y guarda historial de reservas. | Duplica datos que ya están en `pedidos`, `pedido_items` y `recetas`; obliga a sincronizar esa tabla desde 4 flujos distintos, aumentando el riesgo de que una reserva quede colgada y acoplando `Entregas` y `Pedidos` al manejo interno del stock. |

---

## 3. Decisión

**Se decide:** Mantener la **Alternativa A: reserva lógica dinámica de stock comprometido (`CTE_DISPONIBLE`) calculada desde los pedidos activos con `pago_estado = 'PENDIENTE_PAGO'`, dejando el descuento físico de `inventario` y el registro en `movimientos_inventario` exclusivamente en la transacción de cobro aprobado dentro de `CobroInventario` (`CU-03`).**

**Justificación:** Al no duplicar reservas en una tabla aparte, los pedidos y las recetas siguen siendo la única fuente de verdad. Así se cumplen juntas todas las reglas de `F-01`, `R-01`, `QA-04` y `F-03`:
1. En `CU-01` no se sobrevenden ingredientes porque `comprometido` descuenta lo ya apartado por pedidos en `ENVIADO`, `EN_PREPARACION`, `LISTO` y domicilios `CERRADO` pendientes de cobro (`INC-07`).
2. Cancelar un pedido `ENVIADO`, editar ítems, devolver un domicilio (`DEVUELTO`) o recibir un pago denegado (`402`) nunca toca `inventario` ni ensucia `movimientos_inventario`.
3. Solo un módulo (`CobroInventario`) descuenta stock físico, reforzando la separación definida en [`ADR-002`](ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md).

El costo aceptado —ejecutar el cálculo de `CTE_DISPONIBLE` al validar stock y detectar mermas físicas externas recién al cobrar— es manejable en un restaurante local (con decenas de pedidos abiertos a la vez) y mucho más seguro que mantener tablas paralelas o compensaciones manuales.

---

## 4. Consecuencias

### Positivas

- **Sin estado duplicado:** el stock disponible siempre refleja el estado actual de `pedidos`; ninguna cancelación o devolución puede dejar una reserva "olvidada".
- **Historial real en `movimientos_inventario` (`F-01`):** los registros `CONSUMO` corresponden solo a ventas efectivamente cobradas.
- **Un único responsable de descuento (`ADR-002`):** solo `CobroInventario` resta cantidades en `inventario`, lo que simplifica cuidar `QA-04`.
- **Soporte limpio para domicilios (`F-03`):** un pedido entregado pero aún sin cobrar sigue reservando sus ingredientes hasta que caja registra el pago.

### Costos o consecuencias negativas

- Cada validación en `CU-01` y cada consulta a `/api/inventario` ejecuta la CTE cruzando pedidos pendientes de pago con `pedido_items` y `recetas`.
- Si alguien modifica el inventario por fuera o hay merma en cocina entre `CU-01` y `CU-03`, el error salta al cobrar (`409 INVENTARIO_INCONSISTENTE`) y requiere ajuste manual en bodega/caja.
- Si se edita una receta mientras hay pedidos abiertos sin cobrar, `CU-03` descontará usando la receta actual en la tabla `recetas`.

### Riesgos y mitigaciones

| Riesgo | Mitigación / responsable |
|---|---|
| Que `CTE_DISPONIBLE` se vuelva lenta cuando la tabla `pedidos` acumule miles de registros históricos ya pagados | Crear un índice parcial en PostgreSQL solo para pedidos abiertos sin cobrar (`CREATE INDEX idx_pedidos_stock_comprometido ON pedidos(id) WHERE pago_estado = 'PENDIENTE_PAGO' AND estado IN ('ENVIADO','EN_PREPARACION','LISTO','CERRADO')`); responsable: responsable de persistencia. |
| Edición de recetas en pleno servicio afectando pedidos todavía abiertos | Definir como regla operativa editar recetas fuera de horario de atención o versionar recetas en una iteración futura si el restaurante lo necesita; responsable: equipo de arquitectura. |
| Pedidos a domicilio entregados que queden olvidados en `PENDIENTE_PAGO` bloqueando stock indefinidamente | Mostrar claramente en la vista Caja los pedidos `PENDIENTE_PAGO` (incluyendo domicilios `CERRADO`) para cerrarlos en el arqueo diario; responsable: responsable de presentación/operación. |

---

## 5. Verificación y condiciones para revisar la decisión

- **Evidencia para comprobarla:**
  1. [`tests/cu01-pedidos.test.ts`](../../tests/cu01-pedidos.test.ts): pruebas de stock comprometido por pedidos abiertos, rechazo `409 STOCK_INSUFICIENTE`, liberación al modificar o cancelar y concurrencia en registro de pedidos.
  2. [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts): comprobar que `inventario.cantidad` no baja antes de cobrar, que al cobrar descuenta exactamente `receta × cantidad` dejando `comprometido = 0`, que un `402` no inserta en `movimientos_inventario` y que un faltante revierte todo.
  3. [`tests/cu04-entregas.test.ts`](../../tests/cu04-entregas.test.ts): cobro de un pedido a domicilio ya `CERRADO` y liberación del stock al pasar a `DEVUELTO`.
- **Resultado esperado:**
  - `100 %` de las pruebas en esos tres archivos pasando sin saldos negativos ni diferencias entre `existencia`, `comprometido` y `disponible`.
  - Cuando todos los pedidos abiertos se cobran, cancelan o devuelven, `comprometido === 0` en todos los ingredientes.
  - Consulta `CTE_DISPONIBLE` medida con `EXPLAIN ANALYZE` por debajo de 10 ms usando índice parcial sobre 10 000 pedidos históricos simulados (**supuesto de verificación**).
- **Se revisará esta ADR si:**
  - El negocio decide que el stock físico debe descontarse apenas cocina inicia la preparación (`EN_PREPARACION`) en lugar de al cobrar (`CU-03`), cambiando la regla de `F-01`.
  - Se necesitan cambios frecuentes de recetas durante el servicio (obligaría a congelar la receta usada al crear el pedido).
  - Se incorpora gestión de reembolsos y devoluciones post-pago con registro de merma o reposición.

---

## 6. Trazabilidad y referencias

- **Driver(s):** `QA-04`, `F-01`, `R-01`, `F-03` — en [`README.md`](../../README.md) y [`docs/bitacora.md`](../bitacora.md) (incluyendo `INC-02`, `INC-04` e `INC-07`).
- **Sección de la iteración ADD:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) — Secciones 2, 4, 5 (`PoliticaCierrePostCobro`, `MotorDescuentoReceta`, `PuertoInventarioConsumo`) y 6.
- **Archivos/código afectados o previstos:**
  - Actuales en `main`: [`src/persistence/repositories/inventario.repository.ts`](../../src/persistence/repositories/inventario.repository.ts) (`CTE_DISPONIBLE`, `consumoDePedido`, `descontar`), [`src/application/cobro.service.ts`](../../src/application/cobro.service.ts), [`src/application/pedidos.service.ts`](../../src/application/pedidos.service.ts), [`tests/cu01-pedidos.test.ts`](../../tests/cu01-pedidos.test.ts), [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts), [`tests/cu04-entregas.test.ts`](../../tests/cu04-entregas.test.ts).
  - Previstos (propuesta ADD): `PoliticaCierrePostCobro`, `MotorDescuentoReceta`, `AdaptadorPgCobroInventario` e índice parcial `idx_pedidos_stock_comprometido`.
- **Fuentes consultadas:**
  - Documentación del proyecto Restosistem (`README.md`, `docs/bitacora.md`, `docs/openapi.yaml`).
  - Bass, L., Clements, P., & Kazman, R. *Software Architecture in Practice*.
  - Documentación oficial de PostgreSQL (*Partial Indexes* y *WITH Queries / CTEs*).

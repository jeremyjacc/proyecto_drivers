# Criterio 3 · Registro de la primera iteración ADD

## Datos del equipo

- **Proyecto:** Restosistem (sistema de gestión para restaurantes: pedidos en salón y a domicilio, cocina, control de inventario por recetas y entregas)
- **Integrantes:** `jeremyjacc`
- **Repositorio y rama/commit:** `https://github.com/jeremyjacc/proyecto_drivers.git` — rama `main` (commit base `1d828c2`; referencia de refactorización hexagonal en rama `arquitectura-hexagonal`, commit `ea604ab`)
- **Fecha:** 2026-12-17
- **Iteración:** 1
- **Módulo o elemento seleccionado:** Módulo `CobroInventario` (cobro de pedidos y descuento transaccional de inventario), refinado a partir del subsistema actual de cobro e inventario en `src/application/cobro.service.ts`, `src/persistence/unit-of-work.ts` y `src/persistence/repositories/inventario.repository.ts`

---

## 1. Propósito y alcance de esta iteración

**¿Qué problema de diseño van a atender en esta iteración y qué parte del proyecto van a refinar?**

En esta primera iteración ADD vamos a refinar la parte más delicada de Restosistem: el **cobro de pedidos y el descuento exacto de inventario según recetas** (`CU-03`, en coordinación con las reservas de `CU-01` y el cierre de entregas de `CU-04`). El objetivo es aislar este flujo en un módulo claro y bien acotado que proteja la integridad de los cobros y del stock cuando varias estaciones operan al mismo tiempo en la red local (`QA-04`, `F-01`, `R-01`).

**Dentro del alcance:** definir los límites del módulo `CobroInventario`, sus piezas internas, sus puertos de entrada y salida, las dependencias permitidas y prohibidas, la forma de manejar concurrencia y transacciones, y cómo verificar el diseño.

**Fuera del alcance:** programar el módulo nuevo en esta entrega (el criterio evalúa diseño y decisiones), cambiar el tablero de cocina o pasar de *polling* a notificaciones *push* (`QA-01`), integrar pasarelas bancarias reales, facturación electrónica del SRI, reembolsos automáticos o autenticación/roles.

> *Nota:* En el documento se diferencia lo que ya está hecho y probado en el repositorio (**hecho**), las condiciones de operación asumidas (**supuesto**) y el diseño planteado para esta iteración (**propuesta**).

---

## 2. Driver arquitectónico que guiará la iteración

- **ID y nombre del driver:** `QA-04` — Integridad de datos y consistencia transaccional de cobros e inventario bajo concurrencia (ligado directamente a `F-01` *Control exacto de inventario y ventas*, la restricción `R-01` *receta obligatoria* y los casos de uso `CU-01` y `CU-03`).
- **Tipo:** Atributo de calidad (fiabilidad e integridad de datos), respaldado por `F-01` (funcional) y `R-01` (restricción de negocio).
- **Fuente:** Documentación de drivers y árbol de utilidad del Criterio 1 (Partes 1 y 2), resumidos en la matriz de trazabilidad de [`README.md`](../../README.md) y [`docs/bitacora.md`](../bitacora.md).
- **Prioridad e importancia:** **Alta / Alta** (primer lugar en el árbol de utilidad del proyecto: alto impacto para caja y administración del restaurante, y alto riesgo técnico por concurrencia). Un fallo aquí se traduce directo en dinero mal cobrado o inventario descuadrado.
- **Riesgo o incertidumbre:** En horas pico, cuando caja cobra varios pedidos mientras los meseros siguen registrando órdenes en paralelo, pueden darse carreras sobre ingredientes compartidos, cobros aprobados dos veces por reintentos de red o doble clic, *deadlocks* si dos transacciones actualizan ingredientes en distinto orden, o problemas de mantenimiento porque hoy `CobroService` depende de una `UnidadDeTrabajo` que le da acceso a los 8 repositorios del sistema.

> *Sobre la trazabilidad:* El ID `QA-04` y sus métricas (`0` cobros aprobados duplicados, `0` saldos negativos bajo concurrencia, rollback completo ante stock insuficiente y descuento atómico por transacción) salen tal cual de [`README.md`](../../README.md) y [`docs/bitacora.md`](../bitacora.md). No se cambió el driver; únicamente se completó la tabla de las 6 partes del escenario de calidad para aplicar ADD.

### 2.1 Escenario del atributo de calidad (`QA-04`)

| Parte | Descripción del equipo |
|---|---|
| Fuente del estímulo | Cajero(s) operando desde la vista Caja en la LAN (mientras meseros en salón o repartidores registran o cierran pedidos al mismo tiempo). |
| Estímulo | Llegan peticiones concurrentes de cobro (`POST /api/pedidos/{id}/pagos`) para un mismo pedido (doble clic o reintento) o para dos o más pedidos distintos cuyos platos comparten los últimos ingredientes disponibles, incluyendo casos de pago denegado (`402`) o merma física previa. |
| Artefacto | Módulo `CobroInventario` (lógica de `CU-03`, evaluación de pago y descuento por receta) y tablas transaccionales en PostgreSQL (`pedidos`, `pagos`, `inventario`, `movimientos_inventario`, `mesas`). |
| Entorno | Operación normal y hora pico en la red local del restaurante (**supuesto operativo:** hasta 30 mesas activas y varias estaciones conectadas a la vez, según `R-02` y `P-04` en `docs/bitacora.md`), sin depender de Internet externo. |
| Respuesta | El sistema serializa el acceso al pedido y a sus ingredientes en orden determinista dentro de una sola transacción ACID. Si el pago es denegado, guarda el intento sin descontar stock ni cerrar el pedido. Si se aprueba, descuenta exactamente `recetas.cantidad × pedido_items.cantidad`, registra cada movimiento en `movimientos_inventario`, guarda un único pago aprobado y actualiza pedido y mesa. Si falta stock real o el pedido ya estaba pagado, revierte toda la transacción y devuelve `409 Conflict`. |
| Medida de respuesta | `0` cobros aprobados duplicados por pedido; `0` saldos negativos (`inventario.cantidad >= 0` siempre); `100 %` de rollback ante pago denegado (`402`) o stock insuficiente (`409 INVENTARIO_INCONSISTENTE`); `100 %` de coincidencia entre lo descontado y las filas `CONSUMO` en `movimientos_inventario`; y `0` *deadlocks* en cobros simultáneos con recetas compartidas. |

### 2.2 Drivers funcionales y restricciones que acompañan a `QA-04`

- **`F-01` (`CU-03` y `CU-01`):** el total siempre lo calcula el sistema a partir del pedido; al aprobarse el pago se descuentan ingredientes por receta y se cierra el pedido si es de mesa (`CERRADO`), o se deja `PAGADO` si es a domicilio.
- **`R-01`:** todo plato debe tener receta definida y el descuento debe ser exacto según la cantidad de porciones pedidas.
- **`R-02`:** toda la operación transaccional corre en la red local (Node.js + PostgreSQL local), sin servicios externos ni coordinadores en la nube.

### 2.3 ¿Por qué se toma este driver ahora?

Primero, por impacto real en el negocio: si la pantalla de cocina se retrasa un segundo (`QA-01`), es molesto pero manejable; en cambio, si se cobra doble a un cliente o el inventario queda negativo (`QA-04`), se pierde dinero y se rompe la confianza en el sistema.

Segundo, por el estado actual del código (**hecho verificable en el repo**): en `main`, `CobroService` (`src/application/cobro.service.ts`) trabaja con una `UnidadDeTrabajo` global que expone los 8 repositorios concretos de toda la aplicación (`src/persistence/unit-of-work.ts`). Por otro lado, en la rama `arquitectura-hexagonal` se empezó a separar `CU-01` con puertos y adaptadores en memoria, pero todavía no se cubre `CU-03` ni transacciones reales con PostgreSQL. Resolver primero el límite modular y transaccional de cobro e inventario deja una base ordenada antes de tocar cocina (`QA-01`) o entregas (`QA-05`).

---

## 3. Elemento que se va a descomponer

- **Elemento elegido:** El subsistema actual de **Cobro e Inventario** dentro del monolito en capas (`src/application/cobro.service.ts`, `src/persistence/unit-of-work.ts`, `src/persistence/repositories/inventario.repository.ts`, `src/persistence/repositories/pago.repository.ts`, `src/persistence/repositories/pedido.repository.ts` y `src/domain/reglas.ts`).
- **Responsabilidad actual / situación inicial (hechos verificados en `main`):**
  - `CobroService` depende directamente de `UnidadDeTrabajo` (ubicada en `src/persistence/`), lo que le da visibilidad sobre repositorios que no necesita (`entregas`, `notificaciones`, `ingredientes`, `platos`).
  - El método `cobrar()` concentra demasiadas tareas juntas: valida si el pedido se puede cobrar (incluido el caso de domicilio ya entregado sin pagar de `INC-07`), evalúa el pago, consulta el consumo por receta, recorre un bucle descontando ingrediente por ingrediente, guarda el pago, cierra el pedido y revisa si corresponde liberar la mesa.
  - En `CU-01` existe un bloqueo explícito `FOR UPDATE` (`InventarioRepository.bloquearPorPlatos()`), mientras que en `CU-03` el orden de descuento depende del `ORDER BY r.ingrediente_id` de `consumoDePedido()` seguido de varios `UPDATE ... WHERE cantidad >= $2` y del bloqueo sobre la fila del pedido.
  - Al no tener puertos propios del módulo, hoy no es posible probar `CU-03` con dobles en memoria sin acoplar ni mockear toda la `UnidadDeTrabajo`.
- **Motivo para seleccionarlo en esta iteración:** Es el punto donde más módulos se cruzan (`Pedidos`, `Inventario`, `Ventas`, `Mesas`) y donde los errores de concurrencia son más costosos (`QA-04`). Además, permite llevar el estilo de puertos y adaptadores iniciado en `arquitectura-hexagonal` hacia un flujo transaccional real.
- **Drivers asociados a este elemento:**
  - `QA-04` (primario): transacciones atómicas, cero cobros duplicados, cero saldos negativos y cero *deadlocks*.
  - `F-01` y `R-01` (primarios): total calculado por el sistema y descuento exacto según receta.
  - `F-03` (secundario): compatibilidad con pedidos a domicilio que se cobran antes o después de la entrega (`INC-07`, `CU-03 ∩ CU-04`).
  - `R-02` (restricción): ejecución 100 % local en LAN con PostgreSQL.

---

## 4. Concepto de diseño seleccionado

- **Patrón, táctica o principio que proponen:**
  Se combinan tres decisiones complementarias:
  1. **Puertos y Adaptadores dentro de un monolito modular**, usando una **Unidad de Trabajo acotada al módulo** (solo expone los contratos que `CU-03` realmente usa), detallada en [`ADR-002`](../adr/ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md).
  2. **Bloqueo pesimista ordenado en PostgreSQL** (`SELECT ... FOR UPDATE` primero sobre el pedido y luego sobre los ingredientes en orden ascendente de `ingrediente_id`) junto con restricciones en base de datos (`UNIQUE` parcial en pagos aprobados y `CHECK (cantidad >= 0)`), detallada en [`ADR-001`](../adr/ADR-001-control-concurrencia-cobro-inventario.md).
  3. **Reserva lógica de stock comprometido (`CTE_DISPONIBLE`) y descuento físico diferido al cobro aprobado**, detallada en [`ADR-003`](../adr/ADR-003-reserva-logica-stock-y-descuento-diferido-al-cobro.md).
- **Cómo responde al driver (mecanismo causal):**
  - Al centralizar la transacción detrás de `PuertoTransaccionCobro`, cada llamada a `registrarCobro` abre una transacción ACID en PostgreSQL. Primero bloquea la fila del pedido (`FOR UPDATE`) para que dos cobros simultáneos sobre la misma orden no se pisen. Después bloquea y descuenta las filas de `inventario` siempre por `ingrediente_id` ascendente, evitando ciclos de espera (*deadlocks*) cuando dos pedidos comparten ingredientes.
  - Si el pago sale denegado (`402`), el módulo registra solo el intento `DENEGADO` y nunca llama a `MotorDescuentoReceta`, así que el inventario no se toca. Si el pago es aprobado pero falta stock físico al momento de descontar, el error dispara `ROLLBACK` y revierte cualquier ingrediente ya descontado en esa misma transacción.
  - Como respaldo extra independiente del código Node.js, PostgreSQL mantiene `pagos_un_aprobado_por_pedido` y `CHECK (cantidad >= 0)`: aunque hubiera un error futuro en la aplicación, la base de datos impide grabar un segundo pago aprobado o un saldo negativo.
- **Alternativa de diseño considerada:**
  - Separar Inventario y Ventas en microservicios con Saga (analizada en [`ADR-002`](../adr/ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md)), usar concurrencia optimista con versión y reintentos (analizada en [`ADR-001`](../adr/ADR-001-control-concurrencia-cobro-inventario.md)), o descontar el inventario apenas se registra el pedido en `CU-01` con reversiones al cancelar (analizada en [`ADR-003`](../adr/ADR-003-reserva-logica-stock-y-descuento-diferido-al-cobro.md)).
- **Compromiso o costo aceptado:**
  - Habrá más archivos e interfaces (puertos de entrada/salida y adaptador específico del módulo) que en el monolito en capas actual.
  - También se acepta una espera corta (de milisegundos) por bloqueos de fila cuando dos cobros coinciden en el mismo ingrediente; para la escala de un restaurante local (**supuesto:** hasta 30 mesas activas), preferimos esa serialización breve antes que arriesgar datos inconsistentes o complicar el despliegue en LAN.

---

## 5. Diseño propuesto del módulo

- **Nombre del módulo:** `CobroInventario` (Módulo de Cobro y Descuento Transaccional de Inventario)
- **Responsabilidad principal (una frase):** Calcular el total del pedido, evaluar y registrar el pago, descontar exactamente los ingredientes según receta y cerrar financieramente la orden en una transacción consistente (`QA-04`, `F-01`, `R-01`).
- **Qué no es responsabilidad del módulo:**
  - Crear, editar o cancelar ítems de un pedido (`Pedidos` / `CU-01`).
  - Manejar el tablero de cocina, los estados `ENVIADO → EN_PREPARACION → LISTO` o los avisos a salón/cocina (`Preparacion` / `CU-02`).
  - Asignar repartidores o cambiar estados de envío `ASIGNADA → EN_CAMINO → ENTREGADO | DEVUELTO` (`Entregas` / `CU-04`).
  - Administrar catálogo de platos, recetas o reposiciones de bodega (`Catalogo`).
  - Conectarse a pasarelas bancarias, emitir facturas electrónicas al SRI o gestionar usuarios y permisos (fuera de alcance).
  - Leer peticiones HTTP, validar JSON con Zod o traducir errores a respuestas Express (responsabilidad del adaptador HTTP).
- **Información o decisiones internas que oculta:**
  - Consultas SQL concretas, bloqueos `SELECT ... FOR UPDATE`, ordenamiento por `ingrediente_id` y la CTE de stock comprometido (`CTE_DISPONIBLE`).
  - Estructura física de las tablas (`pagos`, `inventario`, `movimientos_inventario`, `recetas`, `pedidos`, `mesas`) y nombres de índices/restricciones (`pagos_un_aprobado_por_pedido`).
  - Manejo de conexiones y transacciones de `pg` (`BEGIN`, `COMMIT`, `ROLLBACK`) y conversión de códigos de error SQL (como `23505` o `23514`) a errores de dominio.
  - Forma interna de agrupar ingredientes repetidos por receta y redondear montos a 2 decimales (`redondear`).
- **Elementos internos que propone:**

| Elemento interno | Responsabilidad | Colabora con / depende de |
|---|---|---|
| `CobroTransaccionalUseCase` | Implementa el puerto `PuertoCobroPedido`; coordina el caso de uso `CU-03`, abre la transacción acotada y orquesta validación, pago, descuento y cierre. | `PuertoTransaccionCobro`, `EvaluadorPago`, `PoliticaCierrePostCobro`, `MotorDescuentoReceta`, errores de dominio. |
| `EvaluadorPago` (dominio puro) | Aplica las reglas de pago sin tocar base de datos: verifica si el efectivo alcanza y calcula el cambio, o revisa si tarjeta/transferencia fue autorizada o denegada. | Tipos y reglas puras de dominio (`MetodoPago`, `EvaluacionPago`). |
| `PoliticaCierrePostCobro` (dominio puro) | Decide si el pedido puede cobrarse (`LISTO`, o `DOMICILIO` en `CERRADO` con `PENDIENTE_PAGO`), si debe pasar a `CERRADO` (`MESA`) o mantenerse abierto como `PAGADO` (`DOMICILIO`), y si toca liberar mesa. | Entidades puras de dominio (`Pedido`, `EstadoPedido`, `TipoPedido`). |
| `MotorDescuentoReceta` | Obtiene el consumo agrupado por receta, asegura el bloqueo y orden por `ingredienteId` ascendente, descuenta cada ingrediente y registra su movimiento `CONSUMO`; si alguno no alcanza, aborta la transacción. | `PuertoInventarioConsumo` (dentro del contexto transaccional). |
| `AdaptadorPgCobroInventario` (adaptador secundario) | Implementa `PuertoTransaccionCobro` y los 4 puertos de persistencia sobre PostgreSQL: maneja `BEGIN/COMMIT/ROLLBACK`, `FOR UPDATE`, `UPDATE ... WHERE cantidad >= $2` y traduce errores de BD a errores de dominio. | `pg` (`Pool`/`Queryable`), puertos de salida del módulo. |

### 5.1 Interfaz y colaboración

- **Operaciones que expone (puerto de entrada `PuertoCobroPedido`):**
  - `consultarTotal(pedidoId: number): Promise<ResumenTotalPedido>` — Devuelve el total calculado por el sistema y el `pagoEstado` (`GET /api/pedidos/{pedidoId}/total`).
  - `registrarCobro(comando: ComandoCobro): Promise<ResultadoCobro>` — Ejecuta el cobro y descuento atómico de `CU-03` (`POST /api/pedidos/{pedidoId}/pagos`).
  - `listarPagos(pedidoId: number): Promise<PagoRegistrado[]>` — Devuelve los intentos de pago (aprobados y denegados) del pedido (`GET /api/pedidos/{pedidoId}/pagos`).

- **Datos de entrada y salida (sin datos personales reales):**
  - **Entrada `ComandoCobro`:** `{ pedidoId: number; metodo: "EFECTIVO" | "TARJETA" | "TRANSFERENCIA"; montoRecibido?: number; resultadoAutorizacion?: "APROBADO" | "DENEGADO"; motivoDenegacion?: string; referencia?: string }`.
  - **Salida `ResumenTotalPedido`:** `{ pedidoId: number; total: number; pagoEstado: "PENDIENTE_PAGO" | "PAGADO" }`.
  - **Salida `ResultadoCobro`:** `{ pago: PagoRegistrado; pedido: EstadoPedidoPostCobro; cambio: number; ingredientesDescontados: ConsumoIngrediente[] }`.
  - **Errores de dominio:** `PEDIDO_NO_ENCONTRADO` (404), `PEDIDO_YA_PAGADO` (409), `PEDIDO_NO_COBRABLE` (409), `PAGO_DENEGADO` (402), `INVENTARIO_INCONSISTENTE` (409).

- **Dependencias permitidas:**
  - El núcleo de `CobroInventario` solo puede depender del dominio compartido (`entities`, `errors`, reglas puras) y de sus **puertos de salida acotados**:
    - `PuertoTransaccionCobro` (ejecuta un bloque atómico pasando los 4 puertos de abajo)
    - `PuertoPedidoCobrable` (`obtenerBloqueando`, `obtenerResumen`, `marcarPagado`)
    - `PuertoInventarioConsumo` (`bloquearYCalcularConsumoPedido`, `descontarYRegistrarMovimiento`)
    - `PuertoPagos` (`registrarIntento`, `listarPorPedido`)
    - `PuertoMesaLiberacion` (`liberarSiSinPedidosAbiertos`)
  - `CobroController` (adaptador HTTP) solo conoce `PuertoCobroPedido`, DTOs y errores de dominio.
  - Solo la raíz de composición (`src/app.ts` o `src/bootstrap/`) conecta `AdaptadorPgCobroInventario` con `CobroTransaccionalUseCase`.

- **Dependencias que deben evitarse:**
  - El núcleo de `CobroInventario` no puede importar Express, Zod, `pg`, consultas SQL ni la `UnidadDeTrabajo` global (`src/persistence/unit-of-work.ts`).
  - Tampoco debe depender de `PedidosService`, `PreparacionService`, `EntregasService`, `EntregaRepository` ni `NotificacionRepository`.
  - Ningún otro módulo puede descontar físicamente `inventario` ni insertar registros en `pagos` por fuera de `CobroInventario`.

- **Flujo principal de colaboración (`registrarCobro`):**
  1. `CobroController` valida el cuerpo HTTP con Zod y llama a `PuertoCobroPedido.registrarCobro(comando)`.
  2. `CobroTransaccionalUseCase` abre una transacción ACID mediante `PuertoTransaccionCobro.ejecutar(ctx => ...)` (`BEGIN`).
  3. `ctx.pedidos.obtenerBloqueando(pedidoId)` bloquea la fila del pedido (`SELECT ... FOR UPDATE`). Si no existe, se lanza `PEDIDO_NO_ENCONTRADO`.
  4. `PoliticaCierrePostCobro` comprueba si ya está `PAGADO` (`PEDIDO_YA_PAGADO`) o si su estado no es cobrable (`PEDIDO_NO_COBRABLE`, aceptando `LISTO` o `DOMICILIO` en `CERRADO` con pago pendiente).
  5. `EvaluadorPago` revisa el pago usando el total del sistema.
     - *Si el pago es denegado:* se registra el intento `DENEGADO` vía `ctx.pagos.registrarIntento(...)`, se confirma ese registro (`COMMIT`) sin descontar stock ni cerrar la orden, y se lanza `PAGO_DENEGADO` (`402`).
  6. *Si el pago es aprobado:* `MotorDescuentoReceta` llama a `ctx.inventario.bloquearYCalcularConsumoPedido(pedidoId)` para obtener los ingredientes consolidados por receta y bloquear sus filas en `inventario` por `ingrediente_id` ascendente.
  7. Por cada ingrediente en ese orden, `MotorDescuentoReceta` ejecuta `ctx.inventario.descontarYRegistrarMovimiento(ingredienteId, cantidad, pedidoId)`. Si alguno no cumple `cantidad >= requerido`, se lanza `INVENTARIO_INCONSISTENTE` y PostgreSQL hace `ROLLBACK` de toda la transacción (`409`).
  8. Si todos los descuentos pasan, se guarda el pago `APROBADO` (`ctx.pagos.registrarIntento(...)`), respaldado por el índice único parcial `pagos_un_aprobado_por_pedido`.
  9. `PoliticaCierrePostCobro` indica si corresponde cerrar el pedido (`pedido.tipo === "MESA"`); se llama a `ctx.pedidos.marcarPagado(pedidoId, cerrarPedido)` y, si tiene mesa, a `ctx.mesas.liberarSiSinPedidosAbiertos(mesaId)`.
  10. Se confirma la transacción (`COMMIT`) y se devuelve `ResultadoCobro` al controlador (`201`).

### 5.2 Representación arquitectónica del módulo

```mermaid
flowchart LR
    %% Leyenda:
    %% A --> B : A depende de / invoca a B
    %% A -.-> B : A implementa el puerto B

    subgraph AdaptadorIn["Adaptador de Entrada (HTTP)"]
        CTRL["CobroController\n(Express + Zod)"]
    end

    subgraph Modulo["Módulo CobroInventario (Núcleo)"]
        PIN["«Puerto Entrada»\nPuertoCobroPedido"]
        UC["CobroTransaccionalUseCase"]
        EVAL["EvaluadorPago\n(Dominio puro)"]
        POL["PoliticaCierrePostCobro\n(Dominio puro)"]
        MOT["MotorDescuentoReceta"]
        POUT_TX["«Puerto Salida»\nPuertoTransaccionCobro"]
        POUT_R["«Puertos Acotados»\nPedidoCobrable | InventarioConsumo\nPagos | MesaLiberacion"]
    end

    subgraph AdaptadorOut["Adaptador de Salida (Persistencia LAN)"]
        PG["AdaptadorPgCobroInventario\n(BEGIN/COMMIT/ROLLBACK + FOR UPDATE)"]
        DB[("PostgreSQL Local\npedidos, pagos, inventario,\nrecetas, movimientos_inventario")]
    end

    CTRL --> PIN
    UC -.-> PIN
    UC --> EVAL
    UC --> POL
    UC --> MOT
    UC --> POUT_TX
    MOT --> POUT_R
    POUT_TX --> POUT_R
    PG -.-> POUT_TX
    PG -.-> POUT_R
    PG --> DB
```

**Lectura del diagrama:** `A --> B` significa que `A` depende de o invoca a `B`; `A -.-> B` significa que `A` implementa el puerto `B`. Todas las dependencias apuntan hacia el núcleo y sus puertos, de modo que nada dentro de `CobroInventario` conoce Express, Zod ni `pg`.

---

## 6. Verificación del driver y refinamiento

- **¿Cómo comprobarían que el diseño responde al driver (`QA-04`)?**
  1. **Pruebas de concurrencia sobre PostgreSQL real (ya iniciadas en el repo + caso adicional propuesto):** correr pruebas con `Promise.all` en [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts) para dos cobros simultáneos sobre el mismo pedido, dos pedidos compitiendo por el último ingrediente disponible, rollback por merma previa, y sumar un caso cruzado (pedido A con ingredientes `[1, 2]` y pedido B con `[2, 1]` cobrados a la vez) para confirmar que no hay *deadlocks*.
  2. **Pruebas unitarias con puertos en memoria (propuesta habilitada por `ADR-002`):** probar `CobroTransaccionalUseCase`, `EvaluadorPago`, `PoliticaCierrePostCobro` y `MotorDescuentoReceta` sin levantar PostgreSQL.
  3. **Pruebas automáticas de dependencias:** ampliar [`tests/arquitectura-capas.test.ts`](../../tests/arquitectura-capas.test.ts) (siguiendo la idea de `tests/arquitectura-hexagonal.test.ts` en la rama `arquitectura-hexagonal`) para comprobar que `CobroInventario` no importe `express`, `pg`, `zod`, la `UnidadDeTrabajo` global ni repositorios de otros módulos.
  4. **Prueba de carga en LAN (`P-04` pendiente en `docs/bitacora.md`):** simular 30 mesas activas en JMeter o k6 ejecutando pedidos y cobros en paralelo.
- **Medida o evidencia esperada:**
  - `0` pedidos con más de un pago `APROBADO` en la tabla `pagos`.
  - `0` filas en `inventario` con `cantidad < 0` tras toda la suite concurrente.
  - `100 %` de los cobros rechazados por stock (`409`) o pago denegado (`402`) dejan `0` registros en `movimientos_inventario` para el intento fallido y revierten cualquier descuento previo de la misma transacción.
  - `0` errores de *deadlock* (`SQLSTATE 40P01`) en la prueba cruzada de ingredientes compartidos.
  - `0` violaciones en las pruebas automáticas de fronteras de módulos.
- **Restricciones convertidas en reglas para el módulo:**
  - **R-M1 (desde `R-01`):** todo descuento se calcula desde `recetas.cantidad × pedido_items.cantidad`; nunca se aceptan totales ni cantidades enviadas por el cliente.
  - **R-M2 (desde `QA-04`):** el cobro aprobado, el descuento de `inventario`, los registros en `movimientos_inventario` y el cambio de `pago_estado` van en una sola transacción ACID con bloqueo ordenado (`pedidos` y luego `inventario` por `ingrediente_id` ascendente).
  - **R-M3 (desde `QA-04` y `ADR-002`):** `CobroInventario` solo accede a datos a través de sus 4 puertos acotados; tiene prohibido importar `unit-of-work.ts` global o repositorios de `entregas` y `notificaciones`.
  - **R-M4 (desde `R-02`):** toda la ejecución ocurre contra el servidor PostgreSQL local en la LAN, sin llamadas a servicios externos.
- **Riesgos o preguntas que quedan abiertos:**
  - **Merma física fuera del sistema:** si un ingrediente se daña en cocina entre `CU-01` y `CU-03`, el problema salta al cobrar (`409 INVENTARIO_INCONSISTENTE`); todavía falta definir un flujo propio para registrar mermas o ajustes de bodega.
  - **Devolución de un pedido a domicilio ya cobrado:** como ya se anotó en `INC-07` de `docs/bitacora.md`, hoy no existe flujo de reembolso ni reposición automática de stock.
  - **Medición con 30 mesas reales (`P-04`):** queda pendiente correr el benchmark con JMeter para confirmar los tiempos reales de espera bajo contención.
- **¿Qué elemento requiere otra iteración y por qué?:**
  - **Iteración 2 propuesta:** el módulo de **Preparación y Tablero de Cocina (`PreparacionCocina`)**, guiado por **`QA-01`** (actualización en cocina ≤ 2 s con hasta 30 mesas simultáneas), **`F-02`** y **`R-02`**. Hoy la vista Cocina hace *polling* HTTP cada 1.5 s (`public/app.js`), lo que genera peticiones constantes en la LAN y no avisa al instante al salón cuando un pedido queda `LISTO`. Refinar ese módulo en la siguiente iteración permitirá comparar *polling* corto contra Server-Sent Events (SSE) o WebSockets locales.

---

## 7. Resumen de la iteración

En esta primera iteración ADD elegimos `QA-04` (integridad de datos y consistencia transaccional bajo concurrencia), ligado a `F-01` y `R-01`, porque protege directamente el dinero en caja y el stock real de Restosistem. A partir de ese driver descompusimos el flujo actual de cobro e inventario en el monolito (`CobroService`, la `UnidadDeTrabajo` global de ocho repositorios e `InventarioRepository`), donde la mezcla de responsabilidades y el acceso abierto a toda la persistencia complicaban aislar y probar las reglas financieras. Como concepto de diseño combinamos Puertos y Adaptadores con una Unidad de Trabajo acotada, bloqueo pesimista ordenado en PostgreSQL respaldado por restricciones SQL y reserva lógica con descuento físico diferido al cobro. El módulo resultante, `CobroInventario`, agrupa `CobroTransaccionalUseCase`, `EvaluadorPago`, `PoliticaCierrePostCobro`, `MotorDescuentoReceta` y `AdaptadorPgCobroInventario`, exponiendo `PuertoCobroPedido` y ocultando SQL, bloqueos y esquema de tablas. Su cumplimiento se verificará con pruebas concurrentes sobre PostgreSQL real, pruebas unitarias en memoria y validación estática de dependencias, comprobando cero cobros duplicados, cero saldos negativos, rollback total ante fallos y ausencia de interbloqueos.

---

## 8. Trazabilidad

| Driver (ID) | Decisión de diseño | Módulo / interfaz afectada | ADR que la registra | Evidencia de verificación |
|---|---|---|---|---|
| `QA-04`, `F-01`, `R-01`, `R-02` | Bloqueo pesimista ordenado (`FOR UPDATE` en pedido e ingredientes por `ingrediente_id` ascendente) + restricciones BD (`UNIQUE` parcial en pagos y `CHECK >= 0`) en una sola transacción ACID | `CobroInventario` / `MotorDescuentoReceta`, `AdaptadorPgCobroInventario` | [`ADR-001`](../adr/ADR-001-control-concurrencia-cobro-inventario.md) | Pruebas concurrentes (`Promise.all`) en [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts) + prueba cruzada anti-*deadlock* (`0` duplicados, `0` saldos negativos, `100 %` rollback) |
| `QA-04`, `F-01`, `R-01`, `R-02` | Monolito modular con Puertos y Adaptadores y Unidad de Trabajo acotada (`PuertoTransaccionCobro` y 4 puertos mínimos) | `CobroInventario` / `PuertoCobroPedido`, `PuertoTransaccionCobro`, `CobroTransaccionalUseCase` | [`ADR-002`](../adr/ADR-002-desacoplamiento-modulo-cobro-puertos-uow.md) | Pruebas estáticas de dependencias (extensión de [`tests/arquitectura-capas.test.ts`](../../tests/arquitectura-capas.test.ts)) y pruebas unitarias en memoria de `CU-03` |
| `QA-04`, `F-01`, `R-01`, `F-03` | Reserva lógica dinámica (`CTE_DISPONIBLE`) y descuento físico atómico diferido al cobro aprobado (incluyendo domicilio entregado pendiente de pago) | `CobroInventario` / `PuertoInventarioConsumo`, `PoliticaCierrePostCobro` (coordinado con `Pedidos` y `Entregas`) | [`ADR-003`](../adr/ADR-003-reserva-logica-stock-y-descuento-diferido-al-cobro.md) | Pruebas de stock comprometido, cancelación/modificación, pago denegado y cobro post-entrega en [`tests/cu01-pedidos.test.ts`](../../tests/cu01-pedidos.test.ts), [`tests/cu03-cobro.test.ts`](../../tests/cu03-cobro.test.ts) y [`tests/cu04-entregas.test.ts`](../../tests/cu04-entregas.test.ts) |

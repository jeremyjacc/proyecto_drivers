# ADR-002: Desacoplamiento del módulo de cobro e inventario mediante Puertos y Adaptadores con Unidad de Trabajo acotada

- **Estado:** Propuesta
- **Fecha:** 2026-12-17
- **Responsables:** `jeremyjacc`
- **Iteración ADD relacionada:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) (secciones 3, 4, 5 y 6)
- **Módulo(s) relacionado(s):** `CobroInventario`, raíz de composición (`src/app.ts` / `src/bootstrap/`)
- **Drivers relacionados:** `QA-04` (primario), `F-01`, `R-01`, `R-02`

---

## 1. Contexto

### Problema que requiere una decisión

**Hecho en el repositorio:** hoy en la rama `main`, Restosistem es un monolito en capas donde los 5 servicios (`PedidosService`, `PreparacionService`, `CobroService`, `EntregasService` y `CatalogoService`) reciben la misma `UnidadDeTrabajo` definida en `src/persistence/unit-of-work.ts`, la cual expone las 8 clases concretas de repositorio (`MesaRepository`, `IngredienteRepository`, `InventarioRepository`, `PlatoRepository`, `PedidoRepository`, `PagoRepository`, `EntregaRepository` y `NotificacionRepository`). Al mismo tiempo, en la rama `arquitectura-hexagonal` empezamos a aplicar Puertos y Adaptadores solo para `CU-01` con adaptadores en memoria, sin abarcar todavía `CU-03` ni transacciones contra PostgreSQL.

El equipo debe decidir **cómo organizar las fronteras y dependencias del módulo `CobroInventario`** para proteger sus reglas de cobro y descuento (`QA-04`), poder probarlo aislado y alinear `main` con la línea hexagonal, sin complicar el despliegue local del restaurante (`R-02`).

### Drivers y restricciones

- **`QA-04` (Integridad de datos y consistencia transaccional):** las reglas de cobro y descuento por receta deben quedar aisladas de otros módulos para evitar modificaciones accidentales y permitir pruebas tanto unitarias como de integración.
- **`F-01` y `R-01`:** el cálculo del total, la evaluación de pago y el descuento por receta pertenecen al dominio del negocio y no deberían depender de Express, Zod ni del paquete `pg`.
- **`R-02` (Operación 100 % en red local LAN):** el restaurante corre el sistema en hardware local simple; conviene mantener un solo servidor backend y una sola base PostgreSQL, sin agregar *brokers* ni servicios distribuidos.
- **Continuidad del proyecto:** la estructura debe ser compatible con el enfoque de Puertos y Adaptadores probado en la rama `arquitectura-hexagonal` y verificable mediante pruebas automáticas de dependencias.

### Consecuencia de no decidir

Si `CobroService` sigue usando la `UnidadDeTrabajo` global con los 8 repositorios concretos, el servicio de cobro mantiene acceso innecesario a `entregas` y `notificaciones`, probar `CU-03` siempre exige levantar PostgreSQL o mockear los 8 repositorios, y el proyecto queda partido entre dos estilos distintos (`main` en capas y `arquitectura-hexagonal` solo con `CU-01`).

---

## 2. Alternativas consideradas

| Alternativa | Cómo funcionaría | Ventajas respecto a los drivers | Costos, riesgos o límites |
|---|---|---|---|
| **A. Monolito modular con Puertos y Adaptadores y Unidad de Trabajo acotada al módulo** | Se mantiene un solo proceso desplegable en LAN, pero `CobroInventario` define su puerto de entrada (`PuertoCobroPedido`) y sus puertos de salida acotados (`PuertoTransaccionCobro` + 4 contratos mínimos: pedido cobrable, inventario/consumo, pagos y liberación de mesa). `AdaptadorPgCobroInventario` los implementa sobre PostgreSQL y se inyecta en la raíz de composición. | Conserva transacciones ACID locales para `QA-04` y un despliegue sencillo en LAN (`R-02`); corta la dependencia hacia `src/persistence/*` y los otros 4 repositorios; permite pruebas unitarias rápidas en memoria y alinea `CU-03` con `arquitectura-hexagonal`. | Agrega más archivos e interfaces (puertos, DTOs y adaptador del módulo) frente al servicio actual; requiere pruebas automáticas de arquitectura para evitar que alguien vuelva a importar clases de persistencia directo. |
| **B. Seguir con el monolito en capas y la `UnidadDeTrabajo` global actual** | `CobroService` continúa importando `UnidadDeTrabajo` desde `src/persistence/unit-of-work.ts` con acceso a los 8 repositorios concretos, limitándose a ordenar funciones internas dentro del mismo archivo. | No exige crear puertos ni adaptadores nuevos; mantiene menos archivos y conserva las transacciones ACID en LAN (`R-02`). | Mantiene el acoplamiento directo de `application` con clases concretas de `persistence`; nada impide que el código de cobro toque `entregas` o `notificaciones`; complica las pruebas unitarias aisladas y deja sin unir el avance de `arquitectura-hexagonal`. |
| **C. Extraer un microservicio aparte para Inventario y Ventas con Saga** | Se separan `Pedidos/Cocina` y `Cobro/Inventario` en dos servidores con bases de datos distintas, coordinados por HTTP o colas con pasos compensatorios. | Separación física total y posibilidad de escalar cada servicio por su cuenta. | Rompe la simplicidad de operar en una LAN local (`R-02`); cambia una transacción ACID directa por consistencia eventual y Sagas, aumentando el riesgo de fallos parciales contra `QA-04` y sumando trabajo operativo innecesario para un solo restaurante. |

---

## 3. Decisión

**Se decide:** Adoptar la **Alternativa A: diseñar `CobroInventario` como un módulo independiente dentro de un monolito modular usando Puertos y Adaptadores y una Unidad de Trabajo acotada (`PuertoTransaccionCobro`) que expone solo los 4 puertos que `CU-03` necesita.**

**Justificación:** Esta opción resuelve el problema sin irse a los extremos. Por un lado, conserva una sola base PostgreSQL y un solo proceso en la LAN, algo clave para cumplir `QA-04` (transacciones ACID simples) y `R-02` (mantenimiento sencillo en el restaurante). Por otro lado, elimina el acoplamiento que hoy tiene `CobroService` con `src/persistence/unit-of-work.ts` y los repositorios de otros módulos: el núcleo define sus propios puertos y el adaptador PostgreSQL se encarga de implementarlos. El costo extra de crear interfaces y adaptadores es manejable y nos da pruebas unitarias limpias más un patrón repetible para los siguientes módulos.

---

## 4. Consecuencias

### Positivas

- **Dependencias bien orientadas:** el núcleo de `CobroInventario` deja de importar archivos de `src/persistence/`, reduciendo el acoplamiento y protegiendo las reglas de `F-01` y `R-01`.
- **Dos niveles de prueba:** podemos probar toda la lógica de `CU-03` en milisegundos con adaptadores en memoria, manteniendo las pruebas contra PostgreSQL real para concurrencia y SQL (`QA-04`).
- **Despliegue simple en LAN (`R-02`):** el sistema sigue corriendo como un único servicio Node.js + PostgreSQL local.
- **Unificación progresiva:** marca el camino concreto para llevar luego `Preparacion` (`CU-02`) y `Entregas` (`CU-04`) al mismo esquema hexagonal.

### Costos o consecuencias negativas

- Aumenta el número de archivos pequeños (1 puerto de entrada, 5 puertos de salida, DTOs y el adaptador PostgreSQL) respecto al monolito en capas actual.
- Durante la transición convivirán el módulo nuevo (hexagonal) y los servicios que aún siguen en capas dentro de la raíz de composición (`src/app.ts` / `src/bootstrap/`).

### Riesgos y mitigaciones

| Riesgo | Mitigación / responsable |
|---|---|
| Que otro módulo importe clases internas de `CobroInventario` o de su adaptador PostgreSQL saltándose el puerto | Agregar reglas en la suite automática de dependencias (`tests/arquitectura-capas.test.ts` / `tests/arquitectura-hexagonal.test.ts`) para que las pruebas fallen si aparece un import prohibido; responsable: desarrollador de arquitectura. |
| Que los adaptadores en memoria no reproduzcan un rollback real igual que PostgreSQL | Usar los dobles en memoria solo para reglas de negocio y mantener `tests/cu03-cobro.test.ts` sobre PostgreSQL real como verificación definitiva de `QA-04`; responsable: desarrollador de pruebas. |
| Crear demasiadas capas en partes triviales (como listados simples de catálogo) | Aplicar el refinamiento hexagonal de forma gradual, priorizando primero los módulos con mayor riesgo (`CobroInventario`); responsable: equipo de arquitectura. |

---

## 5. Verificación y condiciones para revisar la decisión

- **Evidencia para comprobarla:**
  1. Prueba estática de dependencias (ampliando [`tests/arquitectura-capas.test.ts`](../../tests/arquitectura-capas.test.ts) en línea con `tests/arquitectura-hexagonal.test.ts` de la rama `arquitectura-hexagonal`) verificando que el núcleo de `CobroInventario` solo importe dominio y sus propios puertos.
  2. Suite unitaria de `CobroTransaccionalUseCase` ejecutada con puertos en memoria sin PostgreSQL, complementada por la suite de integración real.
  3. Revisión de imports del módulo comprobando cero referencias desde el núcleo hacia `express`, `pg`, `zod`, `entregas` o `notificaciones`.
- **Resultado esperado:**
  - `0` violaciones en las pruebas automáticas de fronteras arquitectónicas.
  - `100 %` de los casos de `CU-03` (efectivo, tarjeta, pago denegado `402`, doble cobro `409`, rollback por stock y cobro de domicilio entregado) validados en pruebas unitarias e integración.
- **Se revisará esta ADR si:**
  - El proyecto creciera a varios equipos independientes que necesiten desplegar Inventario y Ventas por separado (ahí volvería a tener sentido evaluar microservicios).
  - Se cambiara PostgreSQL por un almacenamiento sin transacciones ACID que impida implementar `PuertoTransaccionCobro`.

---

## 6. Trazabilidad y referencias

- **Driver(s):** `QA-04`, `F-01`, `R-01`, `R-02` — en [`README.md`](../../README.md) y [`docs/bitacora.md`](../bitacora.md).
- **Sección de la iteración ADD:** [`docs/add/iteracion-1.md`](../add/iteracion-1.md) — Secciones 3, 4, 5 (incluyendo 5.1 y 5.2) y 6 (regla `R-M3`).
- **Archivos/código afectados o previstos:**
  - Actuales en `main`: [`src/application/cobro.service.ts`](../../src/application/cobro.service.ts), [`src/persistence/unit-of-work.ts`](../../src/persistence/unit-of-work.ts), [`src/app.ts`](../../src/app.ts), [`tests/arquitectura-capas.test.ts`](../../tests/arquitectura-capas.test.ts).
  - Referencia en rama `arquitectura-hexagonal`: `src/bootstrap/createPedidoModule.ts`, `src/application/ports/*`, `tests/arquitectura-hexagonal.test.ts`.
  - Previstos (propuesta ADD): puertos `PuertoCobroPedido`, `PuertoTransaccionCobro`, `PuertoPedidoCobrable`, `PuertoInventarioConsumo`, `PuertoPagos`, `PuertoMesaLiberacion`, `CobroTransaccionalUseCase` y `AdaptadorPgCobroInventario`.
- **Fuentes consultadas:**
  - Cockburn, A. *Hexagonal Architecture (Ports and Adapters)*.
  - Bass, L., Clements, P., & Kazman, R. *Software Architecture in Practice*.
  - Martin, R. C. *Clean Architecture* (Inversión de Dependencias y Segregación de Interfaces).

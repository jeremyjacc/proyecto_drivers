# Restosistem — Arquitectura Hexagonal (Primer Flujo: CU-01 Registrar Pedido)

Implementación del primer flujo del sistema **Restosistem** (**CU-01: Registrar Pedido**, drivers `F-01`, `F-02` y regla de negocio `R-01`) aplicando **Arquitectura Hexagonal (Puertos y Adaptadores)**, tomando como referencia la arquitectura base de [`francofr93/hexagonal`](https://github.com/francofr93/hexagonal.git).

**Repositorio:** [https://github.com/jeremyjacc/proyecto_drivers.git](https://github.com/jeremyjacc/proyecto_drivers.git) (rama `arquitectura-hexagonal`)

---

## Flujo implementado (CU-01 Registrar Pedido)

- **Registro de pedidos** en salón (`MESA`) o a domicilio (`DOMICILIO`).
- **Validación de stock por receta (`R-01`):** verifica existencias disponibles descontando el stock ya comprometido por pedidos abiertos. Si no alcanza, rechaza el pedido (`409 Conflict`), no lo persiste y emite una notificación al `SALON`.
- **Envío a cocina (`F-02`):** si el stock alcanza, crea el pedido en estado `ENVIADO`, ocupa la mesa (si aplica) y notifica a `COCINA`.
- **Consulta y cancelación (flujo alterno):** permite listar/obtener pedidos y cancelar un pedido mientras permanezca en estado `ENVIADO`, liberando la mesa y el stock comprometido.

---

## Estructura Hexagonal del Proyecto

```text
src/
├── domain/                                    # Núcleo puro (sin dependencias externas ni frameworks)
│   ├── errors.ts                              # Errores de negocio del dominio
│   └── pedido.ts                              # Entidades, invariantes y reglas puras (R-01, totales, cancelación)
├── application/                               # Casos de uso y contratos (puertos)
│   ├── errors/
│   │   └── InvalidPedidoInputError.ts         # Error de validación de entrada de aplicación
│   ├── ports/
│   │   ├── in/                                # Puertos primarios (consumidos por adaptadores de entrada)
│   │   │   ├── RegistrarPedidoPort.ts
│   │   │   ├── ListarPedidosPort.ts
│   │   │   ├── ObtenerPedidoPort.ts
│   │   │   ├── CancelarPedidoPort.ts
│   │   │   └── ConsultarCatalogoPort.ts
│   │   └── out/                               # Puertos secundarios (implementados por adaptadores de salida)
│   │       ├── PedidoRepositoryPort.ts
│   │       ├── MesaRepositoryPort.ts
│   │       ├── PlatoRepositoryPort.ts
│   │       ├── InventarioRepositoryPort.ts
│   │       ├── NotificacionPort.ts
│   │       └── PedidoIdGeneratorPort.ts
│   └── use-cases/                             # Implementación de los casos de uso
│       ├── RegistrarPedidoUseCase.ts
│       ├── ListarPedidosUseCase.ts
│       ├── ObtenerPedidoUseCase.ts
│       ├── CancelarPedidoUseCase.ts
│       └── ConsultarCatalogoUseCase.ts
├── adapters/
│   ├── in/
│   │   └── http/                              # Adaptador primario HTTP (Express)
│   │       ├── PedidoController.ts
│   │       ├── pedidoRoutes.ts
│   │       ├── CatalogoController.ts
│   │       └── catalogoRoutes.ts
│   └── out/
│       ├── memory/                            # Adaptadores secundarios en memoria
│       │   ├── InMemoryRestauranteStore.ts
│       │   ├── InMemoryPedidoRepository.ts
│       │   ├── InMemoryMesaRepository.ts
│       │   ├── InMemoryPlatoRepository.ts
│       │   ├── InMemoryInventarioRepository.ts
│       │   └── InMemoryNotificacionAdapter.ts
│       └── system/                            # Adaptador secundario del sistema (UUID)
│           └── CryptoPedidoIdGenerator.ts
├── bootstrap/                                 # Raíz de composición (inyección de dependencias)
│   └── createPedidoModule.ts
├── app.ts                                     # Configuración de Express
└── main.ts                                    # Punto de entrada HTTP
```

### Regla de Dependencias
- **`domain/`** no importa nada externo (ni Express, ni `application`, ni `adapters`).
- **`application/`** solo depende de `domain/` y define sus propios `ports/in` y `ports/out`.
- **`adapters/in/`** solo conoce los puertos de entrada (`ports/in`), errores y dominio; nunca importa casos de uso concretos ni `adapters/out`.
- **`adapters/out/`** implementa los puertos de salida (`ports/out`) sin conocer HTTP ni casos de uso.
- **`bootstrap/`** es el único punto donde se ensamblan implementaciones concretas.

---

## Instalación y Comandos

Requisitos: **Node.js >= 20** (no requiere base de datos externa gracias a los adaptadores en memoria precargados con mesas, ingredientes y platos de demostración).

```bash
npm install
```

### Ejecutar en desarrollo / producción

```bash
# Modo desarrollo con recarga automática
npm run dev

# Compilar TypeScript y ejecutar
npm run build
npm start
```

El servidor escucha por defecto en `http://localhost:3000`.

### Verificación de tipos y pruebas automatizadas

```bash
# Verificación estricta de TypeScript
npm run typecheck

# Suite de pruebas (reglas de arquitectura hexagonal, dominio y flujo CU-01)
npm test
```

---

## Endpoints Disponibles

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health` | Verifica estado del servicio hexagonal |
| `POST` | `/api/pedidos` | **CU-01:** Registra un pedido (`MESA` o `DOMICILIO`) validando stock por receta (`R-01`) |
| `GET` | `/api/pedidos` | Lista pedidos (filtros opcionales `?estado=ENVIADO&tipo=MESA`) |
| `GET` | `/api/pedidos/:id` | Obtiene un pedido por su ID |
| `POST` | `/api/pedidos/:id/cancelar` | Cancela un pedido en estado `ENVIADO` y libera mesa/stock comprometido |
| `GET` | `/api/mesas` | Lista mesas y su estado (`LIBRE` / `OCUPADA`) |
| `GET` | `/api/platos` | Lista platos de la carta con porciones disponibles calculadas según stock |
| `GET` | `/api/inventario` | Lista existencias, stock comprometido y stock disponible |
| `GET` | `/api/notificaciones` | Lista avisos generados para `COCINA` o `SALON` (`?destino=COCINA`) |

### Ejemplo rápido (`POST /api/pedidos`)

```bash
curl -X POST http://localhost:3000/api/pedidos \
  -H "Content-Type: application/json" \
  -d '{
    "tipo": "MESA",
    "mesaId": 1,
    "notas": "Servir bebidas primero",
    "items": [
      { "platoId": 1, "cantidad": 2, "nota": "sin cebolla" }
    ]
  }'
```

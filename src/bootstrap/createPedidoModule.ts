import { CancelarPedidoUseCase } from "../application/use-cases/CancelarPedidoUseCase.js";
import { ConsultarCatalogoUseCase } from "../application/use-cases/ConsultarCatalogoUseCase.js";
import { ListarPedidosUseCase } from "../application/use-cases/ListarPedidosUseCase.js";
import { ObtenerPedidoUseCase } from "../application/use-cases/ObtenerPedidoUseCase.js";
import { RegistrarPedidoUseCase } from "../application/use-cases/RegistrarPedidoUseCase.js";
import { InMemoryInventarioRepository } from "../adapters/out/memory/InMemoryInventarioRepository.js";
import { InMemoryMesaRepository } from "../adapters/out/memory/InMemoryMesaRepository.js";
import { InMemoryNotificacionAdapter } from "../adapters/out/memory/InMemoryNotificacionAdapter.js";
import { InMemoryPedidoRepository } from "../adapters/out/memory/InMemoryPedidoRepository.js";
import { InMemoryPlatoRepository } from "../adapters/out/memory/InMemoryPlatoRepository.js";
import {
  InMemoryRestauranteStore,
  type DatosInicialesRestaurante,
} from "../adapters/out/memory/InMemoryRestauranteStore.js";

export type { DatosInicialesRestaurante };
import { CryptoPedidoIdGenerator } from "../adapters/out/system/CryptoPedidoIdGenerator.js";
import { CatalogoController } from "../adapters/in/http/CatalogoController.js";
import { PedidoController } from "../adapters/in/http/PedidoController.js";

export interface PedidoModuleControllers {
  pedidoController: PedidoController;
  catalogoController: CatalogoController;
}

// Conecta los repositorios en memoria, los casos de uso y los controladores HTTP.
// Es el único archivo que sabe qué implementaciones concretas estamos usando.
export function createPedidoModule(
  datosIniciales?: DatosInicialesRestaurante,
): PedidoModuleControllers {
  const store = new InMemoryRestauranteStore(datosIniciales);

  // Repositorios y utilidades (adaptadores de salida)
  const pedidoRepository = new InMemoryPedidoRepository(store);
  const mesaRepository = new InMemoryMesaRepository(store);
  const platoRepository = new InMemoryPlatoRepository(store);
  const inventarioRepository = new InMemoryInventarioRepository(store);
  const notificacionAdapter = new InMemoryNotificacionAdapter(store);
  const idGenerator = new CryptoPedidoIdGenerator();

  // Casos de uso del flujo CU-01
  const registrarPedido = new RegistrarPedidoUseCase(
    pedidoRepository,
    mesaRepository,
    platoRepository,
    inventarioRepository,
    notificacionAdapter,
    idGenerator,
  );
  const listarPedidos = new ListarPedidosUseCase(pedidoRepository);
  const obtenerPedido = new ObtenerPedidoUseCase(pedidoRepository);
  const cancelarPedido = new CancelarPedidoUseCase(
    pedidoRepository,
    mesaRepository,
    notificacionAdapter,
  );
  const consultarCatalogo = new ConsultarCatalogoUseCase(
    mesaRepository,
    platoRepository,
    inventarioRepository,
    notificacionAdapter,
  );

  // Controladores HTTP (adaptadores de entrada)
  const pedidoController = new PedidoController(
    registrarPedido,
    listarPedidos,
    obtenerPedido,
    cancelarPedido,
  );
  const catalogoController = new CatalogoController(consultarCatalogo);

  return { pedidoController, catalogoController };
}

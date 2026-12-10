import { PedidoNoEncontradoError } from "../../domain/errors.js";
import { cancelarPedido, type Pedido } from "../../domain/pedido.js";
import { InvalidPedidoInputError } from "../errors/InvalidPedidoInputError.js";
import type { CancelarPedidoPort } from "../ports/in/CancelarPedidoPort.js";
import type { MesaRepositoryPort } from "../ports/out/MesaRepositoryPort.js";
import type { NotificacionPort } from "../ports/out/NotificacionPort.js";
import type { PedidoRepositoryPort } from "../ports/out/PedidoRepositoryPort.js";

/**
 * Flujo alterno de CU-01: cancela un pedido mientras permanezca en estado ENVIADO,
 * libera la mesa (si ya no tiene otros pedidos abiertos) y notifica a cocina.
 */
export class CancelarPedidoUseCase implements CancelarPedidoPort {
  constructor(
    private readonly pedidos: PedidoRepositoryPort,
    private readonly mesas: MesaRepositoryPort,
    private readonly notificaciones: NotificacionPort,
  ) {}

  async execute(pedidoId: unknown): Promise<Pedido> {
    if (typeof pedidoId !== "string" || pedidoId.trim().length === 0) {
      throw new InvalidPedidoInputError("id de pedido es obligatorio.");
    }
    const id = pedidoId.trim();

    const pedido = await this.pedidos.findById(id);
    if (!pedido) {
      throw new PedidoNoEncontradoError(id);
    }

    const cancelado = cancelarPedido(pedido);
    const actualizado = await this.pedidos.update(cancelado);

    if (actualizado.mesa) {
      await this.mesas.liberarSiSinPedidosAbiertos(actualizado.mesa.id);
    }

    await this.notificaciones.enviar(
      "COCINA",
      actualizado.id,
      `Pedido #${actualizado.id} cancelado por el mesero`,
    );

    return actualizado;
  }
}

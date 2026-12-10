import { PedidoNoEncontradoError } from "../../domain/errors.js";
import type { Pedido } from "../../domain/pedido.js";
import { InvalidPedidoInputError } from "../errors/InvalidPedidoInputError.js";
import type { ObtenerPedidoPort } from "../ports/in/ObtenerPedidoPort.js";
import type { PedidoRepositoryPort } from "../ports/out/PedidoRepositoryPort.js";

export class ObtenerPedidoUseCase implements ObtenerPedidoPort {
  constructor(private readonly pedidos: PedidoRepositoryPort) {}

  async execute(pedidoId: unknown): Promise<Pedido> {
    if (typeof pedidoId !== "string" || pedidoId.trim().length === 0) {
      throw new InvalidPedidoInputError("id de pedido es obligatorio.");
    }
    const id = pedidoId.trim();
    const pedido = await this.pedidos.findById(id);
    if (!pedido) {
      throw new PedidoNoEncontradoError(id);
    }
    return pedido;
  }
}

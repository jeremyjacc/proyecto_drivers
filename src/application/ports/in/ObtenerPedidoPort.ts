import type { Pedido } from "../../../domain/pedido.js";

export interface ObtenerPedidoPort {
  execute(pedidoId: unknown): Promise<Pedido>;
}

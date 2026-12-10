import type { Pedido } from "../../../domain/pedido.js";

export interface CancelarPedidoPort {
  execute(pedidoId: unknown): Promise<Pedido>;
}

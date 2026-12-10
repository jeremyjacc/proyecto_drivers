import type { Pedido } from "../../../domain/pedido.js";

export interface ListarPedidosInput {
  estado?: unknown;
  tipo?: unknown;
}

export interface ListarPedidosPort {
  execute(input?: ListarPedidosInput): Promise<Pedido[]>;
}

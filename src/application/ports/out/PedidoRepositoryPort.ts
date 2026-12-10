import type { EstadoPedido, Pedido, TipoPedido } from "../../../domain/pedido.js";

export interface FiltroPedidos {
  estado?: EstadoPedido[];
  tipo?: TipoPedido;
}

export interface PedidoRepositoryPort {
  save(pedido: Pedido): Promise<Pedido>;
  update(pedido: Pedido): Promise<Pedido>;
  findById(id: string): Promise<Pedido | null>;
  findAll(filtro?: FiltroPedidos): Promise<Pedido[]>;
}

import type { Pedido } from "../../../domain/pedido.js";

// Lo que llega desde afuera (por ejemplo el body de Express) antes de validarlo.
export interface RegistrarPedidoInput {
  tipo: unknown;
  mesaId: unknown;
  cliente: unknown;
  direccionEntrega: unknown;
  notas: unknown;
  items: unknown;
}

export interface RegistrarPedidoPort {
  execute(input: RegistrarPedidoInput): Promise<Pedido>;
}

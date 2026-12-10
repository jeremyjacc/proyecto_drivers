import type { Pedido } from "../../../domain/pedido.js";

/** Datos externos recibidos para registrar un pedido; aún no están validados. */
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

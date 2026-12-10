import type { ExistenciaInventario, RequerimientoIngrediente } from "../../../domain/pedido.js";

export interface ItemCantidad {
  platoId: number;
  cantidad: number;
}

export interface InventarioRepositoryPort {
  calcularRequerimientos(
    items: readonly ItemCantidad[],
    excluirPedidoId?: string,
  ): Promise<RequerimientoIngrediente[]>;
  listarExistencias(): Promise<ExistenciaInventario[]>;
}

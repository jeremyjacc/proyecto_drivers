import type {
  ExistenciaInventario,
  RequerimientoIngrediente,
} from "../../../domain/pedido.js";
import type {
  InventarioRepositoryPort,
  ItemCantidad,
} from "../../../application/ports/out/InventarioRepositoryPort.js";
import type { InMemoryRestauranteStore } from "./InMemoryRestauranteStore.js";

const ESTADOS_QUE_COMPROMETEN_STOCK = new Set([
  "ENVIADO",
  "EN_PREPARACION",
  "LISTO",
  "CERRADO",
]);

export class InMemoryInventarioRepository implements InventarioRepositoryPort {
  constructor(private readonly store: InMemoryRestauranteStore) {}

  async listarExistencias(): Promise<ExistenciaInventario[]> {
    const comprometido = this.calcularComprometido();

    return [...this.store.ingredientes.values()]
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .map((ing) => {
        const cantidad = this.store.inventario.get(ing.id) ?? 0;
        const comp = comprometido.get(ing.id) ?? 0;
        return {
          ingredienteId: ing.id,
          ingrediente: ing.nombre,
          unidad: ing.unidad,
          cantidad,
          comprometido: comp,
          disponible: cantidad - comp,
        };
      });
  }

  async calcularRequerimientos(
    items: readonly ItemCantidad[],
    excluirPedidoId?: string,
  ): Promise<RequerimientoIngrediente[]> {
    const comprometido = this.calcularComprometido(excluirPedidoId);

    // Agrupa cantidades solicitadas por platoId (maneja múltiples líneas del mismo plato)
    const cantidadPorPlato = new Map<number, number>();
    for (const item of items) {
      cantidadPorPlato.set(item.platoId, (cantidadPorPlato.get(item.platoId) ?? 0) + item.cantidad);
    }

    // Calcula el total requerido por ingrediente sumando todos los platos del pedido
    const totalPorIngrediente = new Map<number, number>();
    for (const [platoId, cantidad] of cantidadPorPlato.entries()) {
      const plato = this.store.platos.get(platoId);
      if (!plato) continue;
      for (const linea of plato.receta) {
        const requerido = linea.cantidad * cantidad;
        totalPorIngrediente.set(
          linea.ingredienteId,
          (totalPorIngrediente.get(linea.ingredienteId) ?? 0) + requerido,
        );
      }
    }

    const filas: RequerimientoIngrediente[] = [];
    for (const [platoId, cantidad] of cantidadPorPlato.entries()) {
      const plato = this.store.platos.get(platoId);
      if (!plato) continue;

      for (const linea of plato.receta) {
        const existencia = this.store.inventario.get(linea.ingredienteId) ?? 0;
        const comp = comprometido.get(linea.ingredienteId) ?? 0;
        filas.push({
          platoId: plato.id,
          plato: plato.nombre,
          ingredienteId: linea.ingredienteId,
          ingrediente: linea.ingrediente,
          unidad: linea.unidad,
          requeridoPlato: linea.cantidad * cantidad,
          requeridoTotal: totalPorIngrediente.get(linea.ingredienteId) ?? 0,
          disponible: existencia - comp,
        });
      }
    }

    return filas;
  }

  private calcularComprometido(excluirPedidoId?: string): Map<number, number> {
    const comprometido = new Map<number, number>();

    for (const pedido of this.store.pedidos.values()) {
      if (excluirPedidoId && pedido.id === excluirPedidoId) continue;
      if (pedido.pagoEstado !== "PENDIENTE_PAGO") continue;
      if (!ESTADOS_QUE_COMPROMETEN_STOCK.has(pedido.estado)) continue;

      for (const item of pedido.items) {
        const plato = this.store.platos.get(item.platoId);
        if (!plato) continue;
        for (const linea of plato.receta) {
          comprometido.set(
            linea.ingredienteId,
            (comprometido.get(linea.ingredienteId) ?? 0) + linea.cantidad * item.cantidad,
          );
        }
      }
    }

    return comprometido;
  }
}

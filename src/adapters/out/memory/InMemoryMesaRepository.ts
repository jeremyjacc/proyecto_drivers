import type { Mesa } from "../../../domain/pedido.js";
import type { MesaRepositoryPort } from "../../../application/ports/out/MesaRepositoryPort.js";
import type { InMemoryRestauranteStore } from "./InMemoryRestauranteStore.js";

const ESTADOS_ABIERTOS = new Set(["ENVIADO", "EN_PREPARACION", "LISTO"]);

export class InMemoryMesaRepository implements MesaRepositoryPort {
  constructor(private readonly store: InMemoryRestauranteStore) {}

  async findById(id: number): Promise<Mesa | null> {
    const mesa = this.store.mesas.get(id);
    return mesa ? { ...mesa } : null;
  }

  async findAll(): Promise<Mesa[]> {
    return [...this.store.mesas.values()]
      .sort((a, b) => a.numero - b.numero)
      .map((mesa) => ({ ...mesa }));
  }

  async marcarOcupada(id: number): Promise<void> {
    const mesa = this.store.mesas.get(id);
    if (mesa) {
      mesa.estado = "OCUPADA";
    }
  }

  async liberarSiSinPedidosAbiertos(id: number): Promise<void> {
    const mesa = this.store.mesas.get(id);
    if (!mesa) {
      return;
    }

    const tienePedidosAbiertos = [...this.store.pedidos.values()].some(
      (pedido) => pedido.mesa?.id === id && ESTADOS_ABIERTOS.has(pedido.estado),
    );

    if (!tienePedidosAbiertos) {
      mesa.estado = "LIBRE";
    }
  }
}

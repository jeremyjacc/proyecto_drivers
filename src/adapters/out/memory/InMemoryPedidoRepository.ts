import type { Pedido } from "../../../domain/pedido.js";
import type {
  FiltroPedidos,
  PedidoRepositoryPort,
} from "../../../application/ports/out/PedidoRepositoryPort.js";
import type { InMemoryRestauranteStore } from "./InMemoryRestauranteStore.js";

function clonarPedido(pedido: Pedido): Pedido {
  return {
    ...pedido,
    mesa: pedido.mesa ? { ...pedido.mesa } : null,
    cliente: pedido.cliente ? { ...pedido.cliente } : null,
    items: pedido.items.map((item) => ({ ...item })),
  };
}

export class InMemoryPedidoRepository implements PedidoRepositoryPort {
  constructor(private readonly store: InMemoryRestauranteStore) {}

  async save(pedido: Pedido): Promise<Pedido> {
    const copia = clonarPedido(pedido);
    this.store.pedidos.set(copia.id, copia);
    return clonarPedido(copia);
  }

  async update(pedido: Pedido): Promise<Pedido> {
    const copia = clonarPedido(pedido);
    this.store.pedidos.set(copia.id, copia);
    return clonarPedido(copia);
  }

  async findById(id: string): Promise<Pedido | null> {
    const pedido = this.store.pedidos.get(id);
    return pedido ? clonarPedido(pedido) : null;
  }

  async findAll(filtro?: FiltroPedidos): Promise<Pedido[]> {
    let lista = [...this.store.pedidos.values()];

    if (filtro?.estado && filtro.estado.length > 0) {
      const estados = new Set(filtro.estado);
      lista = lista.filter((pedido) => estados.has(pedido.estado));
    }

    if (filtro?.tipo) {
      lista = lista.filter((pedido) => pedido.tipo === filtro.tipo);
    }

    return lista
      .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))
      .map(clonarPedido);
  }
}

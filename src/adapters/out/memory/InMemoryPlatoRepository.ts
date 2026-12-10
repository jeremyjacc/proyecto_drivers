import type { Plato } from "../../../domain/pedido.js";
import type { PlatoRepositoryPort } from "../../../application/ports/out/PlatoRepositoryPort.js";
import type { InMemoryRestauranteStore } from "./InMemoryRestauranteStore.js";

function clonarPlato(plato: Plato): Plato {
  return {
    ...plato,
    receta: plato.receta.map((linea) => ({ ...linea })),
  };
}

export class InMemoryPlatoRepository implements PlatoRepositoryPort {
  constructor(private readonly store: InMemoryRestauranteStore) {}

  async findByIds(ids: number[]): Promise<Plato[]> {
    const encontrados: Plato[] = [];
    for (const id of ids) {
      const plato = this.store.platos.get(id);
      if (plato) {
        encontrados.push(clonarPlato(plato));
      }
    }
    return encontrados.sort((a, b) => a.id - b.id);
  }

  async findAll(): Promise<Plato[]> {
    return [...this.store.platos.values()]
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .map(clonarPlato);
  }
}

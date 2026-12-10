import type { Plato } from "../../../domain/pedido.js";

export interface PlatoRepositoryPort {
  findByIds(ids: number[]): Promise<Plato[]>;
  findAll(): Promise<Plato[]>;
}

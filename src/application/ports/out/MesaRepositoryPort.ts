import type { Mesa } from "../../../domain/pedido.js";

export interface MesaRepositoryPort {
  findById(id: number): Promise<Mesa | null>;
  findAll(): Promise<Mesa[]>;
  marcarOcupada(id: number): Promise<void>;
  liberarSiSinPedidosAbiertos(id: number): Promise<void>;
}

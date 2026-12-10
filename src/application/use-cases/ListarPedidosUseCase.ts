import type { EstadoPedido, Pedido, TipoPedido } from "../../domain/pedido.js";
import { InvalidPedidoInputError } from "../errors/InvalidPedidoInputError.js";
import type { ListarPedidosInput, ListarPedidosPort } from "../ports/in/ListarPedidosPort.js";
import type { FiltroPedidos, PedidoRepositoryPort } from "../ports/out/PedidoRepositoryPort.js";

const ESTADOS_VALIDOS = new Set<EstadoPedido>([
  "ENVIADO",
  "EN_PREPARACION",
  "LISTO",
  "CERRADO",
  "CANCELADO",
  "DEVUELTO",
]);

export class ListarPedidosUseCase implements ListarPedidosPort {
  constructor(private readonly pedidos: PedidoRepositoryPort) {}

  async execute(input?: ListarPedidosInput): Promise<Pedido[]> {
    const filtro: FiltroPedidos = {};

    if (input?.tipo !== undefined) {
      if (input.tipo !== "MESA" && input.tipo !== "DOMICILIO") {
        throw new InvalidPedidoInputError("tipo debe ser 'MESA' o 'DOMICILIO'.");
      }
      filtro.tipo = input.tipo as TipoPedido;
    }

    if (input?.estado !== undefined) {
      if (typeof input.estado !== "string" || input.estado.trim().length === 0) {
        throw new InvalidPedidoInputError("estado debe ser una lista separada por comas de estados válidos.");
      }
      const estados = input.estado
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const estado of estados) {
        if (!ESTADOS_VALIDOS.has(estado as EstadoPedido)) {
          throw new InvalidPedidoInputError(`Estado de pedido inválido: '${estado}'.`);
        }
      }
      filtro.estado = estados as EstadoPedido[];
    }

    return this.pedidos.findAll(filtro);
  }
}

import type { EstadoPedido, PlatoBloqueado } from "./pedido.js";

/**
 * Error base de reglas de negocio del dominio.
 * No conoce HTTP ni detalles de transporte: el adaptador de entrada decide
 * cómo representarlo ante el cliente.
 */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** R-01: Uno o más platos del pedido no tienen ingredientes disponibles suficientes. */
export class StockInsuficienteError extends DomainError {
  constructor(public readonly platosBloqueados: PlatoBloqueado[]) {
    super(
      "STOCK_INSUFICIENTE",
      "No hay existencias suficientes para algunos platillos; el pedido fue rechazado.",
      { platosBloqueados },
    );
  }
}

export class MesaNoEncontradaError extends DomainError {
  constructor(mesaId: number) {
    super("MESA_NO_ENCONTRADA", `No existe la mesa ${mesaId}.`, { mesaId });
  }
}

export class PlatoNoEncontradoError extends DomainError {
  constructor(platosInexistentes: number[]) {
    super("PLATO_NO_ENCONTRADO", "Hay platos inexistentes en el pedido.", { platosInexistentes });
  }
}

export class PlatoNoDisponibleError extends DomainError {
  constructor(code: "PLATO_INACTIVO" | "PLATO_SIN_RECETA", message: string, platos: number[]) {
    super(code, message, { platos });
  }
}

export class PedidoNoEncontradoError extends DomainError {
  constructor(pedidoId: string) {
    super("PEDIDO_NO_ENCONTRADO", `No existe el pedido ${pedidoId}.`, { pedidoId });
  }
}

export class EstadoPedidoInvalidoError extends DomainError {
  constructor(estadoActual: EstadoPedido, accion: string) {
    super(
      "ESTADO_PEDIDO_INVALIDO",
      `El pedido ya está ${estadoActual}; solo se puede ${accion} mientras está en estado ENVIADO.`,
      { estadoActual, estadoPermitido: "ENVIADO" },
    );
  }
}

export class InvariantePedidoError extends DomainError {
  constructor(message: string) {
    super("INVARIANTE_PEDIDO_INVALIDA", message);
  }
}

import type { RequestHandler, Response } from "express";
import {
  EstadoPedidoInvalidoError,
  InvariantePedidoError,
  MesaNoEncontradaError,
  PedidoNoEncontradoError,
  PlatoNoDisponibleError,
  PlatoNoEncontradoError,
  StockInsuficienteError,
} from "../../../domain/errors.js";
import { InvalidPedidoInputError } from "../../../application/errors/InvalidPedidoInputError.js";
import type { CancelarPedidoPort } from "../../../application/ports/in/CancelarPedidoPort.js";
import type { ListarPedidosPort } from "../../../application/ports/in/ListarPedidosPort.js";
import type { ObtenerPedidoPort } from "../../../application/ports/in/ObtenerPedidoPort.js";
import type {
  RegistrarPedidoInput,
  RegistrarPedidoPort,
} from "../../../application/ports/in/RegistrarPedidoPort.js";

function extractRegistrarInput(body: unknown): RegistrarPedidoInput {
  const data =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};

  return {
    tipo: data.tipo,
    mesaId: data.mesaId,
    cliente: data.cliente,
    direccionEntrega: data.direccionEntrega,
    notas: data.notas,
    items: data.items,
  };
}

// Traduce los errores del dominio y aplicación a códigos HTTP para el cliente.
function sendError(error: unknown, response: Response): void {
  if (error instanceof InvalidPedidoInputError) {
    response.status(400).json({ error: { codigo: error.code, mensaje: error.message } });
    return;
  }

  if (error instanceof InvariantePedidoError) {
    response.status(400).json({ error: { codigo: error.code, mensaje: error.message } });
    return;
  }

  if (
    error instanceof MesaNoEncontradaError ||
    error instanceof PlatoNoEncontradoError ||
    error instanceof PedidoNoEncontradoError
  ) {
    response.status(404).json({
      error: { codigo: error.code, mensaje: error.message, detalles: error.details },
    });
    return;
  }

  if (
    error instanceof StockInsuficienteError ||
    error instanceof PlatoNoDisponibleError ||
    error instanceof EstadoPedidoInvalidoError
  ) {
    response.status(409).json({
      error: { codigo: error.code, mensaje: error.message, detalles: error.details },
    });
    return;
  }

  console.error(error);
  response.status(500).json({
    error: { codigo: "ERROR_INTERNO", mensaje: "Error interno del servidor." },
  });
}

export class PedidoController {
  constructor(
    private readonly registrarPedido: RegistrarPedidoPort,
    private readonly listarPedidos: ListarPedidosPort,
    private readonly obtenerPedido: ObtenerPedidoPort,
    private readonly cancelarPedido: CancelarPedidoPort,
  ) {}

  readonly create: RequestHandler = async (request, response) => {
    try {
      const pedido = await this.registrarPedido.execute(extractRegistrarInput(request.body));
      response.status(201).location(`/api/pedidos/${pedido.id}`).json(pedido);
    } catch (error) {
      sendError(error, response);
    }
  };

  readonly list: RequestHandler = async (request, response) => {
    try {
      const pedidos = await this.listarPedidos.execute({
        estado: request.query.estado,
        tipo: request.query.tipo,
      });
      response.status(200).json(pedidos);
    } catch (error) {
      sendError(error, response);
    }
  };

  readonly getById: RequestHandler = async (request, response) => {
    try {
      const pedido = await this.obtenerPedido.execute(request.params.id);
      response.status(200).json(pedido);
    } catch (error) {
      sendError(error, response);
    }
  };

  readonly cancel: RequestHandler = async (request, response) => {
    try {
      const pedido = await this.cancelarPedido.execute(request.params.id);
      response.status(200).json(pedido);
    } catch (error) {
      sendError(error, response);
    }
  };
}

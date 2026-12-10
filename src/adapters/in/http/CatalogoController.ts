import type { RequestHandler } from "express";
import type { DestinoNotificacion } from "../../../domain/pedido.js";
import type { ConsultarCatalogoPort } from "../../../application/ports/in/ConsultarCatalogoPort.js";

export class CatalogoController {
  constructor(private readonly catalogo: ConsultarCatalogoPort) {}

  readonly listarMesas: RequestHandler = async (_request, response) => {
    const mesas = await this.catalogo.listarMesas();
    response.status(200).json(mesas);
  };

  readonly listarPlatos: RequestHandler = async (_request, response) => {
    const platos = await this.catalogo.listarPlatos();
    response.status(200).json(platos);
  };

  readonly listarInventario: RequestHandler = async (_request, response) => {
    const inventario = await this.catalogo.listarInventario();
    response.status(200).json(inventario);
  };

  readonly listarNotificaciones: RequestHandler = async (request, response) => {
    const rawDestino = request.query.destino;
    if (rawDestino !== undefined && rawDestino !== "SALON" && rawDestino !== "COCINA") {
      response.status(400).json({
        error: { codigo: "DATOS_INVALIDOS", mensaje: "destino debe ser 'SALON' o 'COCINA'." },
      });
      return;
    }

    const destino = rawDestino as DestinoNotificacion | undefined;
    const notificaciones = await this.catalogo.listarNotificaciones(destino);
    response.status(200).json(notificaciones);
  };
}

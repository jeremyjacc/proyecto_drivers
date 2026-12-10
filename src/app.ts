import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { createCatalogoRoutes } from "./adapters/in/http/catalogoRoutes.js";
import { createPedidoRoutes } from "./adapters/in/http/pedidoRoutes.js";
import {
  createPedidoModule,
  type DatosInicialesRestaurante,
} from "./bootstrap/createPedidoModule.js";

export function createApp(datosIniciales?: DatosInicialesRestaurante): Express {
  const app = express();
  const { pedidoController, catalogoController } = createPedidoModule(datosIniciales);

  app.use(express.json());

  app.get("/health", (_request, response) => {
    response.status(200).json({
      status: "ok hexagonal",
      proyecto: "Restosistem",
      flujo: "CU-01 Registrar pedido",
    });
  });

  app.use("/api/pedidos", createPedidoRoutes(pedidoController));
  app.use("/api", createCatalogoRoutes(catalogoController));

  // Si llega un JSON roto en el body, devolvemos 400 en vez de 500.
  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if ((error as { type?: string } | null)?.type === "entity.parse.failed") {
      response.status(400).json({
        error: { codigo: "JSON_INVALIDO", mensaje: "El cuerpo de la solicitud no es JSON válido." },
      });
      return;
    }
    next(error);
  });

  app.use((request, response) => {
    response.status(404).json({
      error: { codigo: "RUTA_NO_ENCONTRADA", mensaje: `No existe ${request.method} ${request.path}` },
    });
  });

  return app;
}

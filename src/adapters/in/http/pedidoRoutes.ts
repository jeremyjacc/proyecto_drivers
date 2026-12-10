import { Router } from "express";
import type { PedidoController } from "./PedidoController.js";

export function createPedidoRoutes(controller: PedidoController): Router {
  const router = Router();
  router.post("/", controller.create);
  router.get("/", controller.list);
  router.get("/:id", controller.getById);
  router.post("/:id/cancelar", controller.cancel);
  return router;
}

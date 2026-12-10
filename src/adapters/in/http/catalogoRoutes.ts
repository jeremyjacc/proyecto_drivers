import { Router } from "express";
import type { CatalogoController } from "./CatalogoController.js";

export function createCatalogoRoutes(controller: CatalogoController): Router {
  const router = Router();
  router.get("/mesas", controller.listarMesas);
  router.get("/platos", controller.listarPlatos);
  router.get("/inventario", controller.listarInventario);
  router.get("/notificaciones", controller.listarNotificaciones);
  return router;
}

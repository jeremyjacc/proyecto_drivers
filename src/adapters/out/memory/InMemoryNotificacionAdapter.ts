import { randomUUID } from "node:crypto";
import type { DestinoNotificacion, Notificacion } from "../../../domain/pedido.js";
import type { NotificacionPort } from "../../../application/ports/out/NotificacionPort.js";
import type { InMemoryRestauranteStore } from "./InMemoryRestauranteStore.js";

export class InMemoryNotificacionAdapter implements NotificacionPort {
  constructor(private readonly store: InMemoryRestauranteStore) {}

  async enviar(
    destino: DestinoNotificacion,
    pedidoId: string | null,
    mensaje: string,
  ): Promise<Notificacion> {
    const notificacion: Notificacion = {
      id: randomUUID(),
      destino,
      pedidoId,
      mensaje,
      creadaEn: new Date().toISOString(),
    };
    this.store.notificaciones.push(notificacion);
    return { ...notificacion };
  }

  async listar(destino?: DestinoNotificacion): Promise<Notificacion[]> {
    const lista = destino
      ? this.store.notificaciones.filter((n) => n.destino === destino)
      : this.store.notificaciones;
    return lista.map((n) => ({ ...n }));
  }
}

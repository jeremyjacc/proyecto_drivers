import type { DestinoNotificacion, Notificacion } from "../../../domain/pedido.js";

export interface NotificacionPort {
  enviar(destino: DestinoNotificacion, pedidoId: string | null, mensaje: string): Promise<Notificacion>;
  listar(destino?: DestinoNotificacion): Promise<Notificacion[]>;
}

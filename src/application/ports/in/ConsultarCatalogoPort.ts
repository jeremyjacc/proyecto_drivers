import type {
  DestinoNotificacion,
  ExistenciaInventario,
  Mesa,
  Notificacion,
  PlatoConDisponibilidad,
} from "../../../domain/pedido.js";

export interface ConsultarCatalogoPort {
  listarMesas(): Promise<Mesa[]>;
  listarPlatos(): Promise<PlatoConDisponibilidad[]>;
  listarInventario(): Promise<ExistenciaInventario[]>;
  listarNotificaciones(destino?: DestinoNotificacion): Promise<Notificacion[]>;
}

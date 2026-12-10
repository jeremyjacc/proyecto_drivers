import {
  calcularPorcionesDisponibles,
  type DestinoNotificacion,
  type ExistenciaInventario,
  type Mesa,
  type Notificacion,
  type PlatoConDisponibilidad,
} from "../../domain/pedido.js";
import type { ConsultarCatalogoPort } from "../ports/in/ConsultarCatalogoPort.js";
import type { InventarioRepositoryPort } from "../ports/out/InventarioRepositoryPort.js";
import type { MesaRepositoryPort } from "../ports/out/MesaRepositoryPort.js";
import type { NotificacionPort } from "../ports/out/NotificacionPort.js";
import type { PlatoRepositoryPort } from "../ports/out/PlatoRepositoryPort.js";

export class ConsultarCatalogoUseCase implements ConsultarCatalogoPort {
  constructor(
    private readonly mesas: MesaRepositoryPort,
    private readonly platos: PlatoRepositoryPort,
    private readonly inventario: InventarioRepositoryPort,
    private readonly notificaciones: NotificacionPort,
  ) {}

  async listarMesas(): Promise<Mesa[]> {
    return this.mesas.findAll();
  }

  async listarPlatos(): Promise<PlatoConDisponibilidad[]> {
    const [platos, existencias] = await Promise.all([
      this.platos.findAll(),
      this.inventario.listarExistencias(),
    ]);

    const disponiblePorIngrediente = new Map(
      existencias.map((e) => [e.ingredienteId, e.disponible]),
    );

    return platos.map((plato) => {
      const porcionesDisponibles = calcularPorcionesDisponibles(plato, disponiblePorIngrediente);
      return {
        ...plato,
        porcionesDisponibles,
        disponible: plato.activo && porcionesDisponibles > 0,
      };
    });
  }

  async listarInventario(): Promise<ExistenciaInventario[]> {
    return this.inventario.listarExistencias();
  }

  async listarNotificaciones(destino?: DestinoNotificacion): Promise<Notificacion[]> {
    return this.notificaciones.listar(destino);
  }
}

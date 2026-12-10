import {
  MesaNoEncontradaError,
  PlatoNoDisponibleError,
  PlatoNoEncontradoError,
  StockInsuficienteError,
} from "../../domain/errors.js";
import {
  construirPedido,
  evaluarStockPorReceta,
  type DatosCliente,
  type ItemValorado,
  type Pedido,
  type TipoPedido,
} from "../../domain/pedido.js";
import { InvalidPedidoInputError } from "../errors/InvalidPedidoInputError.js";
import type { RegistrarPedidoInput, RegistrarPedidoPort } from "../ports/in/RegistrarPedidoPort.js";
import type { InventarioRepositoryPort } from "../ports/out/InventarioRepositoryPort.js";
import type { MesaRepositoryPort } from "../ports/out/MesaRepositoryPort.js";
import type { NotificacionPort } from "../ports/out/NotificacionPort.js";
import type { PedidoIdGeneratorPort } from "../ports/out/PedidoIdGeneratorPort.js";
import type { PedidoRepositoryPort } from "../ports/out/PedidoRepositoryPort.js";
import type { PlatoRepositoryPort } from "../ports/out/PlatoRepositoryPort.js";

interface ItemValidado {
  platoId: number;
  cantidad: number;
  nota: string | null;
}

interface DatosPedidoValidados {
  tipo: TipoPedido;
  mesaId: number | null;
  cliente: DatosCliente | null;
  direccionEntrega: string | null;
  notas: string | null;
  items: ItemValidado[];
}

/**
 * CU-01: Registrar pedido (Drivers F-01, F-02; Regla R-01).
 * Valida la entrada, verifica existencias según receta incluyendo stock comprometido,
 * rechaza y notifica al salón si no alcanza, o registra el pedido y notifica a cocina.
 */
export class RegistrarPedidoUseCase implements RegistrarPedidoPort {
  constructor(
    private readonly pedidos: PedidoRepositoryPort,
    private readonly mesas: MesaRepositoryPort,
    private readonly platos: PlatoRepositoryPort,
    private readonly inventario: InventarioRepositoryPort,
    private readonly notificaciones: NotificacionPort,
    private readonly ids: PedidoIdGeneratorPort,
  ) {}

  async execute(input: RegistrarPedidoInput): Promise<Pedido> {
    const datos = this.validateInput(input);

    let mesaAsociada: { id: number; numero: number } | null = null;
    if (datos.tipo === "MESA") {
      const mesa = await this.mesas.findById(datos.mesaId!);
      if (!mesa) {
        throw new MesaNoEncontradaError(datos.mesaId!);
      }
      mesaAsociada = { id: mesa.id, numero: mesa.numero };
    }

    const itemsValorados = await this.validarYValorarPlatos(datos.items);

    // R-01: validar existencias por receta contemplando lo comprometido por pedidos abiertos
    const requerimientos = await this.inventario.calcularRequerimientos(
      itemsValorados.map((item) => ({ platoId: item.platoId, cantidad: item.cantidad })),
    );
    const bloqueados = evaluarStockPorReceta(requerimientos);

    if (bloqueados.length > 0) {
      await this.notificaciones.enviar(
        "SALON",
        null,
        `Pedido bloqueado por falta de inventario: ${bloqueados.map((b) => b.plato).join(", ")}`,
      );
      throw new StockInsuficienteError(bloqueados);
    }

    const pedido = construirPedido(this.ids.next(), {
      tipo: datos.tipo,
      mesa: mesaAsociada,
      cliente: datos.cliente,
      direccionEntrega: datos.direccionEntrega,
      notas: datos.notas,
      items: itemsValorados,
    });

    const guardado = await this.pedidos.save(pedido);

    if (mesaAsociada) {
      await this.mesas.marcarOcupada(mesaAsociada.id);
    }

    await this.notificaciones.enviar(
      "COCINA",
      guardado.id,
      `Nuevo pedido #${guardado.id} enviado a cocina`,
    );

    return guardado;
  }

  private async validarYValorarPlatos(items: ItemValidado[]): Promise<ItemValorado[]> {
    const idsUnicos = [...new Set(items.map((item) => item.platoId))];
    const encontrados = await this.platos.findByIds(idsUnicos);
    const porId = new Map(encontrados.map((plato) => [plato.id, plato]));

    const inexistentes = idsUnicos.filter((id) => !porId.has(id));
    if (inexistentes.length > 0) {
      throw new PlatoNoEncontradoError(inexistentes);
    }

    const inactivos = encontrados.filter((plato) => !plato.activo).map((plato) => plato.id);
    if (inactivos.length > 0) {
      throw new PlatoNoDisponibleError(
        "PLATO_INACTIVO",
        "Hay platos no disponibles en la carta.",
        inactivos,
      );
    }

    const sinReceta = encontrados
      .filter((plato) => plato.receta.length === 0)
      .map((plato) => plato.id);
    if (sinReceta.length > 0) {
      throw new PlatoNoDisponibleError(
        "PLATO_SIN_RECETA",
        "Hay platos sin receta definida (R-01).",
        sinReceta,
      );
    }

    return items.map((item) => {
      const plato = porId.get(item.platoId)!;
      return {
        platoId: plato.id,
        plato: plato.nombre,
        cantidad: item.cantidad,
        precioUnitario: plato.precio,
        nota: item.nota,
      };
    });
  }

  private validateInput(input: RegistrarPedidoInput): DatosPedidoValidados {
    const tipo = this.parseTipo(input.tipo);
    const notas = this.optionalText(input.notas, "notas", 300);
    const items = this.parseItems(input.items);

    if (tipo === "MESA") {
      if (input.cliente !== undefined || input.direccionEntrega !== undefined) {
        throw new InvalidPedidoInputError(
          "Un pedido de mesa no debe incluir cliente ni direccionEntrega.",
        );
      }
      const mesaId = this.positiveInteger(input.mesaId, "mesaId");
      return {
        tipo,
        mesaId,
        cliente: null,
        direccionEntrega: null,
        notas,
        items,
      };
    }

    if (input.mesaId !== undefined) {
      throw new InvalidPedidoInputError("Un pedido a domicilio no debe incluir mesaId.");
    }
    const cliente = this.parseCliente(input.cliente);
    const direccionEntrega = this.requiredText(input.direccionEntrega, "direccionEntrega", 300);

    return {
      tipo,
      mesaId: null,
      cliente,
      direccionEntrega,
      notas,
      items,
    };
  }

  private parseTipo(value: unknown): TipoPedido {
    if (value !== "MESA" && value !== "DOMICILIO") {
      throw new InvalidPedidoInputError("tipo es obligatorio y debe ser 'MESA' o 'DOMICILIO'.");
    }
    return value;
  }

  private parseCliente(value: unknown): DatosCliente {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new InvalidPedidoInputError(
        "cliente es obligatorio para pedidos a domicilio y debe incluir nombre y telefono.",
      );
    }
    const record = value as Record<string, unknown>;
    return {
      nombre: this.requiredText(record.nombre, "cliente.nombre", 100),
      telefono: this.requiredText(record.telefono, "cliente.telefono", 30),
    };
  }

  private parseItems(value: unknown): ItemValidado[] {
    if (!Array.isArray(value) || value.length === 0) {
      throw new InvalidPedidoInputError("items es obligatorio y debe contener al menos un platillo.");
    }

    return value.map((entry, index) => {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw new InvalidPedidoInputError(`items[${index}] debe ser un objeto válido.`);
      }
      const item = entry as Record<string, unknown>;
      const platoId = this.positiveInteger(item.platoId, `items[${index}].platoId`);
      const cantidad = this.positiveInteger(item.cantidad, `items[${index}].cantidad`);
      if (cantidad > 100) {
        throw new InvalidPedidoInputError(`items[${index}].cantidad no puede superar 100.`);
      }
      const nota = this.optionalText(item.nota, `items[${index}].nota`, 200);
      return { platoId, cantidad, nota };
    });
  }

  private positiveInteger(value: unknown, field: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
      throw new InvalidPedidoInputError(`${field} debe ser un número entero positivo.`);
    }
    return value;
  }

  private requiredText(value: unknown, field: string, maxLength: number): string {
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new InvalidPedidoInputError(`${field} es obligatorio y debe ser texto.`);
    }
    const trimmed = value.trim();
    if (trimmed.length > maxLength) {
      throw new InvalidPedidoInputError(`${field} no debe exceder ${maxLength} caracteres.`);
    }
    return trimmed;
  }

  private optionalText(value: unknown, field: string, maxLength: number): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value !== "string") {
      throw new InvalidPedidoInputError(`${field} debe ser texto.`);
    }
    const trimmed = value.trim();
    if (trimmed.length > maxLength) {
      throw new InvalidPedidoInputError(`${field} no debe exceder ${maxLength} caracteres.`);
    }
    return trimmed.length > 0 ? trimmed : null;
  }
}

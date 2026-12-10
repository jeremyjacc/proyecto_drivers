import { EstadoPedidoInvalidoError, InvariantePedidoError } from "./errors.js";

export type TipoPedido = "MESA" | "DOMICILIO";

export type EstadoPedido =
  | "ENVIADO"
  | "EN_PREPARACION"
  | "LISTO"
  | "CERRADO"
  | "CANCELADO"
  | "DEVUELTO";

export type EstadoPago = "PENDIENTE_PAGO" | "PAGADO";

export type EstadoMesa = "LIBRE" | "OCUPADA";

export type DestinoNotificacion = "SALON" | "COCINA";

export interface Mesa {
  id: number;
  numero: number;
  estado: EstadoMesa;
}

export interface Ingrediente {
  id: number;
  nombre: string;
  unidad: string;
}

export interface ExistenciaInventario {
  ingredienteId: number;
  ingrediente: string;
  unidad: string;
  cantidad: number;
  comprometido: number;
  disponible: number;
}

export interface RecetaLinea {
  ingredienteId: number;
  ingrediente: string;
  unidad: string;
  cantidad: number;
}

export interface Plato {
  id: number;
  nombre: string;
  precio: number;
  activo: boolean;
  receta: RecetaLinea[];
}

export interface PlatoConDisponibilidad extends Plato {
  porcionesDisponibles: number;
  disponible: boolean;
}

export interface DatosCliente {
  nombre: string;
  telefono: string;
}

export interface PedidoItem {
  platoId: number;
  plato: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  nota: string | null;
}

export interface Pedido {
  id: string;
  tipo: TipoPedido;
  estado: EstadoPedido;
  pagoEstado: EstadoPago;
  mesa: { id: number; numero: number } | null;
  cliente: DatosCliente | null;
  direccionEntrega: string | null;
  notas: string | null;
  total: number;
  items: PedidoItem[];
  creadoEn: string;
  actualizadoEn: string;
}

export interface Notificacion {
  id: string;
  destino: DestinoNotificacion;
  pedidoId: string | null;
  mensaje: string;
  creadaEn: string;
}

export interface ItemValorado {
  platoId: number;
  plato: string;
  cantidad: number;
  precioUnitario: number;
  nota: string | null;
}

export interface DatosConstruccionPedido {
  tipo: TipoPedido;
  mesa: { id: number; numero: number } | null;
  cliente: DatosCliente | null;
  direccionEntrega: string | null;
  notas: string | null;
  items: ItemValorado[];
}

export interface RequerimientoIngrediente {
  platoId: number;
  plato: string;
  ingredienteId: number;
  ingrediente: string;
  unidad: string;
  requeridoPlato: number;
  requeridoTotal: number;
  disponible: number;
}

export interface FaltanteIngrediente {
  ingredienteId: number;
  ingrediente: string;
  unidad: string;
  requerido: number;
  disponible: number;
}

export interface PlatoBloqueado {
  platoId: number;
  plato: string;
  faltantes: FaltanteIngrediente[];
}

/** Redondea montos monetarios a 2 decimales de forma segura. */
export function redondear(valor: number, decimales = 2): number {
  const factor = 10 ** decimales;
  return Math.round((valor + Number.EPSILON) * factor) / factor;
}

/** Calcula el total de un pedido a partir de sus ítems valorados. */
export function calcularTotalPedido(
  items: ReadonlyArray<{ precioUnitario: number; cantidad: number }>,
): number {
  return redondear(items.reduce((acc, item) => acc + item.precioUnitario * item.cantidad, 0));
}

/**
 * R-01: Un plato queda bloqueado cuando alguno de sus ingredientes base no alcanza
 * para cubrir el total requerido por TODO el pedido (considerando stock ya comprometido).
 */
export function evaluarStockPorReceta(
  requerimientos: readonly RequerimientoIngrediente[],
): PlatoBloqueado[] {
  const bloqueados = new Map<number, PlatoBloqueado>();

  for (const req of requerimientos) {
    if (req.requeridoTotal > req.disponible) {
      const entrada = bloqueados.get(req.platoId) ?? {
        platoId: req.platoId,
        plato: req.plato,
        faltantes: [],
      };

      entrada.faltantes.push({
        ingredienteId: req.ingredienteId,
        ingrediente: req.ingrediente,
        unidad: req.unidad,
        requerido: req.requeridoTotal,
        disponible: Math.max(req.disponible, 0),
      });

      bloqueados.set(req.platoId, entrada);
    }
  }

  return [...bloqueados.values()];
}

/** Calcula cuántas porciones de un plato se pueden preparar con el stock disponible actual. */
export function calcularPorcionesDisponibles(
  plato: Plato,
  disponiblePorIngrediente: ReadonlyMap<number, number>,
): number {
  if (!plato.activo || plato.receta.length === 0) {
    return 0;
  }

  let minimo = Number.POSITIVE_INFINITY;
  for (const linea of plato.receta) {
    const disponible = Math.max(disponiblePorIngrediente.get(linea.ingredienteId) ?? 0, 0);
    const porciones = Math.floor(disponible / linea.cantidad);
    if (porciones < minimo) {
      minimo = porciones;
    }
  }

  return Number.isFinite(minimo) ? Math.max(minimo, 0) : 0;
}

/**
 * Construye un pedido válido para el flujo CU-01 garantizando las invariantes del dominio.
 */
export function construirPedido(
  id: string,
  datos: DatosConstruccionPedido,
  fecha: Date = new Date(),
): Pedido {
  if (datos.items.length === 0) {
    throw new InvariantePedidoError("El pedido debe contener al menos un platillo.");
  }

  if (datos.tipo === "MESA" && !datos.mesa) {
    throw new InvariantePedidoError("Un pedido de mesa debe estar asociado a una mesa.");
  }

  if (datos.tipo === "DOMICILIO" && (!datos.cliente || !datos.direccionEntrega)) {
    throw new InvariantePedidoError("Un pedido a domicilio requiere cliente y dirección de entrega.");
  }

  const items: PedidoItem[] = datos.items.map((item) => {
    if (!Number.isInteger(item.cantidad) || item.cantidad <= 0) {
      throw new InvariantePedidoError("La cantidad de cada platillo debe ser un entero positivo.");
    }
    return {
      platoId: item.platoId,
      plato: item.plato,
      cantidad: item.cantidad,
      precioUnitario: item.precioUnitario,
      subtotal: redondear(item.precioUnitario * item.cantidad),
      nota: item.nota,
    };
  });

  const iso = fecha.toISOString();

  return {
    id,
    tipo: datos.tipo,
    estado: "ENVIADO",
    pagoEstado: "PENDIENTE_PAGO",
    mesa: datos.tipo === "MESA" ? datos.mesa : null,
    cliente: datos.tipo === "DOMICILIO" ? datos.cliente : null,
    direccionEntrega: datos.tipo === "DOMICILIO" ? datos.direccionEntrega : null,
    notas: datos.notas,
    total: calcularTotalPedido(items),
    items,
    creadoEn: iso,
    actualizadoEn: iso,
  };
}

/**
 * Regla de negocio de CU-01 (flujo alterno): un pedido solo puede cancelarse
 * antes de iniciar su preparación (estado ENVIADO).
 */
export function cancelarPedido(pedido: Pedido, fecha: Date = new Date()): Pedido {
  if (pedido.estado !== "ENVIADO") {
    throw new EstadoPedidoInvalidoError(pedido.estado, "cancelar");
  }

  return {
    ...pedido,
    estado: "CANCELADO",
    actualizadoEn: fecha.toISOString(),
  };
}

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

// Errores propios del dominio (no saben nada de HTTP; el controlador decide qué status devolver).

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class StockInsuficienteError extends DomainError {
  constructor(public readonly platosBloqueados: PlatoBloqueado[]) {
    super(
      "STOCK_INSUFICIENTE",
      "No hay existencias suficientes para algunos platillos; el pedido fue rechazado.",
      { platosBloqueados },
    );
  }
}

export class MesaNoEncontradaError extends DomainError {
  constructor(mesaId: number) {
    super("MESA_NO_ENCONTRADA", `No existe la mesa ${mesaId}.`, { mesaId });
  }
}

export class PlatoNoEncontradoError extends DomainError {
  constructor(platosInexistentes: number[]) {
    super("PLATO_NO_ENCONTRADO", "Hay platos inexistentes en el pedido.", { platosInexistentes });
  }
}

export class PlatoNoDisponibleError extends DomainError {
  constructor(code: "PLATO_INACTIVO" | "PLATO_SIN_RECETA", message: string, platos: number[]) {
    super(code, message, { platos });
  }
}

export class PedidoNoEncontradoError extends DomainError {
  constructor(pedidoId: string) {
    super("PEDIDO_NO_ENCONTRADO", `No existe el pedido ${pedidoId}.`, { pedidoId });
  }
}

export class EstadoPedidoInvalidoError extends DomainError {
  constructor(estadoActual: EstadoPedido, accion: string) {
    super(
      "ESTADO_PEDIDO_INVALIDO",
      `El pedido ya está ${estadoActual}; solo se puede ${accion} mientras está en estado ENVIADO.`,
      { estadoActual, estadoPermitido: "ENVIADO" },
    );
  }
}

export class InvariantePedidoError extends DomainError {
  constructor(message: string) {
    super("INVARIANTE_PEDIDO_INVALIDA", message);
  }
}

// Redondeo simple a 2 decimales para evitar decimales raros con dinero.
export function redondear(valor: number, decimales = 2): number {
  const factor = 10 ** decimales;
  return Math.round((valor + Number.EPSILON) * factor) / factor;
}

// Suma el precio por cantidad de cada ítem del pedido.
export function calcularTotalPedido(
  items: ReadonlyArray<{ precioUnitario: number; cantidad: number }>,
): number {
  return redondear(items.reduce((acc, item) => acc + item.precioUnitario * item.cantidad, 0));
}

// Regla R-01: si falta aunque sea un ingrediente para cubrir todo el pedido, bloqueamos el plato.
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

// Calcula cuántos platos se pueden preparar todavía según el ingrediente que menos alcance.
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

// Arma el pedido validando las reglas básicas (mesa o domicilio, cantidades y total).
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

// Solo se puede cancelar un pedido si cocina todavía no empezó a prepararlo.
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

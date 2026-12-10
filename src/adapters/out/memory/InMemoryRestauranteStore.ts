import type {
  Ingrediente,
  Mesa,
  Notificacion,
  Pedido,
  Plato,
} from "../../../domain/pedido.js";

export interface StockInicial {
  ingrediente: Ingrediente;
  cantidad: number;
}

export interface DatosInicialesRestaurante {
  mesas: Mesa[];
  stock: StockInicial[];
  platos: Plato[];
}

/**
 * Almacén en memoria compartido entre los adaptadores de salida `memory/`.
 * Mantiene el estado coherente de mesas, inventario, platos, pedidos y notificaciones
 * sin acoplar el dominio ni la aplicación a ninguna tecnología de persistencia.
 */
export class InMemoryRestauranteStore {
  readonly mesas = new Map<number, Mesa>();
  readonly ingredientes = new Map<number, Ingrediente>();
  readonly inventario = new Map<number, number>();
  readonly platos = new Map<number, Plato>();
  readonly pedidos = new Map<string, Pedido>();
  readonly notificaciones: Notificacion[] = [];

  constructor(iniciales?: DatosInicialesRestaurante) {
    const datos = iniciales ?? crearDatosDemoRestaurante();
    for (const mesa of datos.mesas) {
      this.mesas.set(mesa.id, { ...mesa });
    }
    for (const item of datos.stock) {
      this.ingredientes.set(item.ingrediente.id, { ...item.ingrediente });
      this.inventario.set(item.ingrediente.id, item.cantidad);
    }
    for (const plato of datos.platos) {
      this.platos.set(plato.id, {
        ...plato,
        receta: plato.receta.map((r) => ({ ...r })),
      });
    }
  }
}

/** Datos de demostración precargados para ejecutar y probar CU-01 de inmediato. */
export function crearDatosDemoRestaurante(): DatosInicialesRestaurante {
  const carne: Ingrediente = { id: 1, nombre: "Carne de res", unidad: "g" };
  const pan: Ingrediente = { id: 2, nombre: "Pan de hamburguesa", unidad: "u" };
  const queso: Ingrediente = { id: 3, nombre: "Queso", unidad: "g" };
  const papas: Ingrediente = { id: 4, nombre: "Papas", unidad: "g" };

  return {
    mesas: [
      { id: 1, numero: 1, estado: "LIBRE" },
      { id: 2, numero: 2, estado: "LIBRE" },
      { id: 3, numero: 3, estado: "LIBRE" },
    ],
    stock: [
      { ingrediente: carne, cantidad: 5000 },
      { ingrediente: pan, cantidad: 40 },
      { ingrediente: queso, cantidad: 1000 },
      { ingrediente: papas, cantidad: 4000 },
    ],
    platos: [
      {
        id: 1,
        nombre: "Hamburguesa clásica",
        precio: 8.5,
        activo: true,
        receta: [
          { ingredienteId: carne.id, ingrediente: carne.nombre, unidad: carne.unidad, cantidad: 150 },
          { ingredienteId: pan.id, ingrediente: pan.nombre, unidad: pan.unidad, cantidad: 1 },
          { ingredienteId: queso.id, ingrediente: queso.nombre, unidad: queso.unidad, cantidad: 30 },
        ],
      },
      {
        id: 2,
        nombre: "Porción de papas",
        precio: 3.25,
        activo: true,
        receta: [
          { ingredienteId: papas.id, ingrediente: papas.nombre, unidad: papas.unidad, cantidad: 250 },
        ],
      },
    ],
  };
}

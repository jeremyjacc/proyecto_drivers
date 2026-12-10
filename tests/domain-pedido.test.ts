import { describe, expect, it } from "vitest";
import { EstadoPedidoInvalidoError, InvariantePedidoError } from "../src/domain/errors.js";
import {
  calcularPorcionesDisponibles,
  calcularTotalPedido,
  cancelarPedido,
  construirPedido,
  evaluarStockPorReceta,
  type Plato,
} from "../src/domain/pedido.js";

describe("Dominio puro — CU-01 Pedido y regla R-01", () => {
  it("construye un pedido de mesa en estado ENVIADO con subtotales y total redondeados", () => {
    const fecha = new Date("2026-12-10T16:00:00.000Z");
    const pedido = construirPedido(
      "ped-1",
      {
        tipo: "MESA",
        mesa: { id: 1, numero: 1 },
        cliente: null,
        direccionEntrega: null,
        notas: "sin cebolla",
        items: [
          { platoId: 1, plato: "Hamburguesa clásica", cantidad: 2, precioUnitario: 8.5, nota: null },
          { platoId: 2, plato: "Porción de papas", cantidad: 1, precioUnitario: 3.25, nota: "extra sal" },
        ],
      },
      fecha,
    );

    expect(pedido.estado).toBe("ENVIADO");
    expect(pedido.pagoEstado).toBe("PENDIENTE_PAGO");
    expect(pedido.total).toBe(20.25);
    expect(pedido.items[0].subtotal).toBe(17);
    expect(pedido.creadoEn).toBe(fecha.toISOString());
  });

  it("impide construir pedidos que violan invariantes del dominio", () => {
    expect(() =>
      construirPedido("p-1", {
        tipo: "MESA",
        mesa: null,
        cliente: null,
        direccionEntrega: null,
        notas: null,
        items: [{ platoId: 1, plato: "A", cantidad: 1, precioUnitario: 5, nota: null }],
      }),
    ).toThrow(InvariantePedidoError);

    expect(() =>
      construirPedido("p-2", {
        tipo: "DOMICILIO",
        mesa: null,
        cliente: null,
        direccionEntrega: null,
        notas: null,
        items: [{ platoId: 1, plato: "A", cantidad: 1, precioUnitario: 5, nota: null }],
      }),
    ).toThrow(InvariantePedidoError);
  });

  it("R-01: bloquea platos cuando el requerimiento total supera lo disponible", () => {
    const bloqueados = evaluarStockPorReceta([
      {
        platoId: 1,
        plato: "Hamburguesa clásica",
        ingredienteId: 1,
        ingrediente: "Carne de res",
        unidad: "g",
        requeridoPlato: 600,
        requeridoTotal: 600,
        disponible: 500,
      },
    ]);

    expect(bloqueados).toHaveLength(1);
    expect(bloqueados[0].plato).toBe("Hamburguesa clásica");
    expect(bloqueados[0].faltantes[0]).toMatchObject({
      ingrediente: "Carne de res",
      requerido: 600,
      disponible: 500,
    });
  });

  it("calcula correctamente las porciones disponibles según el ingrediente limitante", () => {
    const hamburguesa: Plato = {
      id: 1,
      nombre: "Hamburguesa clásica",
      precio: 8.5,
      activo: true,
      receta: [
        { ingredienteId: 1, ingrediente: "Carne", unidad: "g", cantidad: 150 },
        { ingredienteId: 2, ingrediente: "Pan", unidad: "u", cantidad: 1 },
      ],
    };

    const porciones = calcularPorcionesDisponibles(
      hamburguesa,
      new Map([
        [1, 500], // alcanza para 3
        [2, 10],  // alcanza para 10
      ]),
    );
    expect(porciones).toBe(3);
  });

  it("permite cancelar un pedido ENVIADO y rechaza cancelar uno ya cancelado o en preparación", () => {
    const pedido = construirPedido("p-3", {
      tipo: "MESA",
      mesa: { id: 1, numero: 1 },
      cliente: null,
      direccionEntrega: null,
      notas: null,
      items: [{ platoId: 1, plato: "Hamburguesa", cantidad: 1, precioUnitario: 8.5, nota: null }],
    });

    const cancelado = cancelarPedido(pedido);
    expect(cancelado.estado).toBe("CANCELADO");
    expect(() => cancelarPedido(cancelado)).toThrow(EstadoPedidoInvalidoError);
    expect(() => cancelarPedido({ ...pedido, estado: "EN_PREPARACION" })).toThrow(
      EstadoPedidoInvalidoError,
    );
  });

  it("calcula totales evitando errores de punto flotante", () => {
    expect(calcularTotalPedido([{ precioUnitario: 0.1, cantidad: 3 }])).toBe(0.3);
  });
});

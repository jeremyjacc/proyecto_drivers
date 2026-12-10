import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { DatosInicialesRestaurante } from "../src/bootstrap/createPedidoModule.js";
import { InMemoryInventarioRepository } from "../src/adapters/out/memory/InMemoryInventarioRepository.js";
import { InMemoryMesaRepository } from "../src/adapters/out/memory/InMemoryMesaRepository.js";
import { InMemoryNotificacionAdapter } from "../src/adapters/out/memory/InMemoryNotificacionAdapter.js";
import { InMemoryPedidoRepository } from "../src/adapters/out/memory/InMemoryPedidoRepository.js";
import { InMemoryPlatoRepository } from "../src/adapters/out/memory/InMemoryPlatoRepository.js";
import { InMemoryRestauranteStore } from "../src/adapters/out/memory/InMemoryRestauranteStore.js";
import { RegistrarPedidoUseCase } from "../src/application/use-cases/RegistrarPedidoUseCase.js";
import { StockInsuficienteError } from "../src/domain/pedido.js";

function crearDatosPrueba(): DatosInicialesRestaurante {
  const carne = { id: 1, nombre: "Carne", unidad: "g" };
  const pan = { id: 2, nombre: "Pan", unidad: "u" };
  return {
    mesas: [
      { id: 1, numero: 1, estado: "LIBRE" },
      { id: 2, numero: 2, estado: "LIBRE" },
    ],
    stock: [
      { ingrediente: carne, cantidad: 500 }, // alcanza para 3 hamburguesas (450 g)
      { ingrediente: pan, cantidad: 10 },
    ],
    platos: [
      {
        id: 1,
        nombre: "Hamburguesa",
        precio: 8.5,
        activo: true,
        receta: [
          { ingredienteId: 1, ingrediente: "Carne", unidad: "g", cantidad: 150 },
          { ingredienteId: 2, ingrediente: "Pan", unidad: "u", cantidad: 1 },
        ],
      },
    ],
  };
}

const domicilioValido = {
  cliente: { nombre: "Ana Pérez", telefono: "0991234567" },
  direccionEntrega: "Av. Malecón 123, Manta",
};

describe("CU-01 Registrar pedido — Caso de uso aislado (sin HTTP)", () => {
  it("ejecuta el caso de uso directamente inyectando adaptadores de salida", async () => {
    const store = new InMemoryRestauranteStore(crearDatosPrueba());
    const useCase = new RegistrarPedidoUseCase(
      new InMemoryPedidoRepository(store),
      new InMemoryMesaRepository(store),
      new InMemoryPlatoRepository(store),
      new InMemoryInventarioRepository(store),
      new InMemoryNotificacionAdapter(store),
      { next: () => "pedido-fijo-001" },
    );

    const pedido = await useCase.execute({
      tipo: "MESA",
      mesaId: 1,
      cliente: undefined,
      direccionEntrega: undefined,
      notas: "Sin cebolla",
      items: [{ platoId: 1, cantidad: 2, nota: "término medio" }],
    });

    expect(pedido.id).toBe("pedido-fijo-001");
    expect(pedido.estado).toBe("ENVIADO");
    expect(pedido.total).toBe(17);

    // Con 300 g comprometidos, pedir 2 más (300 g > 200 g disponibles) debe fallar con StockInsuficienteError
    await expect(
      useCase.execute({
        tipo: "MESA",
        mesaId: 2,
        cliente: undefined,
        direccionEntrega: undefined,
        notas: undefined,
        items: [{ platoId: 1, cantidad: 2 }],
      }),
    ).rejects.toThrow(StockInsuficienteError);
  });
});

describe("CU-01 Registrar pedido — Adaptador HTTP (Arquitectura Hexagonal)", () => {
  it("GET /health responde 200 confirmando el servicio hexagonal", async () => {
    const app = createApp(crearDatosPrueba());
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok hexagonal");
  });

  it("registra un pedido de mesa (201), ocupa la mesa y notifica a cocina", async () => {
    const app = createApp(crearDatosPrueba());

    const res = await request(app)
      .post("/api/pedidos")
      .send({
        tipo: "MESA",
        mesaId: 1,
        items: [{ platoId: 1, cantidad: 2, nota: "sin cebolla" }],
      });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/pedidos/${res.body.id}`);
    expect(res.body).toMatchObject({
      tipo: "MESA",
      estado: "ENVIADO",
      pagoEstado: "PENDIENTE_PAGO",
      total: 17,
      mesa: { id: 1, numero: 1 },
    });
    expect(res.body.items[0]).toMatchObject({
      plato: "Hamburguesa",
      cantidad: 2,
      subtotal: 17,
      nota: "sin cebolla",
    });

    const getRes = await request(app).get(`/api/pedidos/${res.body.id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.id).toBe(res.body.id);

    const mesasRes = await request(app).get("/api/mesas");
    expect(mesasRes.body[0].estado).toBe("OCUPADA");

    const cocinaNotifs = await request(app).get("/api/notificaciones?destino=COCINA");
    expect(cocinaNotifs.body).toHaveLength(1);
    expect(cocinaNotifs.body[0].pedidoId).toBe(res.body.id);
  });

  it("registra un pedido a domicilio con cliente y dirección (201)", async () => {
    const app = createApp(crearDatosPrueba());

    const res = await request(app)
      .post("/api/pedidos")
      .send({
        tipo: "DOMICILIO",
        ...domicilioValido,
        items: [{ platoId: 1, cantidad: 1 }],
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tipo: "DOMICILIO",
      mesa: null,
      cliente: domicilioValido.cliente,
      direccionEntrega: domicilioValido.direccionEntrega,
      total: 8.5,
    });
  });

  it("R-01: rechaza con 409 cuando falta stock, no persiste el pedido y notifica al salón", async () => {
    const app = createApp(crearDatosPrueba());

    // 4 hamburguesas = 600 g de carne; solo existen 500 g
    const res = await request(app)
      .post("/api/pedidos")
      .send({
        tipo: "MESA",
        mesaId: 1,
        items: [{ platoId: 1, cantidad: 4 }],
      });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe("STOCK_INSUFICIENTE");
    expect(res.body.error.detalles.platosBloqueados[0]).toMatchObject({
      plato: "Hamburguesa",
      faltantes: [expect.objectContaining({ ingrediente: "Carne", requerido: 600, disponible: 500 })],
    });

    expect((await request(app).get("/api/pedidos")).body).toHaveLength(0);
    expect((await request(app).get("/api/mesas")).body[0].estado).toBe("LIBRE");

    const salonNotifs = await request(app).get("/api/notificaciones?destino=SALON");
    expect(salonNotifs.body).toHaveLength(1);
    expect(salonNotifs.body[0].mensaje).toContain("Hamburguesa");
  });

  it("R-01: el stock comprometido por pedidos abiertos cuenta contra nuevos pedidos", async () => {
    const app = createApp(crearDatosPrueba());

    // Pedido 1: 3 hamburguesas = 450 g comprometidos
    const ok = await request(app)
      .post("/api/pedidos")
      .send({ tipo: "MESA", mesaId: 1, items: [{ platoId: 1, cantidad: 3 }] });
    expect(ok.status).toBe(201);

    // Pedido 2: +1 hamburguesa (150 g > 50 g disponibles)
    const rechazo = await request(app)
      .post("/api/pedidos")
      .send({ tipo: "MESA", mesaId: 2, items: [{ platoId: 1, cantidad: 1 }] });
    expect(rechazo.status).toBe(409);
    expect(rechazo.body.error.codigo).toBe("STOCK_INSUFICIENTE");

    const inv = await request(app).get("/api/inventario");
    expect(inv.body.find((i: { ingrediente: string }) => i.ingrediente === "Carne")).toMatchObject({
      cantidad: 500,
      comprometido: 450,
      disponible: 50,
    });
  });

  it("cancela un pedido ENVIADO, libera la mesa, libera stock comprometido y notifica a cocina", async () => {
    const app = createApp(crearDatosPrueba());

    const creado = await request(app)
      .post("/api/pedidos")
      .send({ tipo: "MESA", mesaId: 1, items: [{ platoId: 1, cantidad: 3 }] });
    expect(creado.status).toBe(201);

    const cancelado = await request(app).post(`/api/pedidos/${creado.body.id}/cancelar`);
    expect(cancelado.status).toBe(200);
    expect(cancelado.body.estado).toBe("CANCELADO");

    // Mesa libre nuevamente
    expect((await request(app).get("/api/mesas")).body[0].estado).toBe("LIBRE");
    // Platos vuelven a tener 3 porciones disponibles
    expect((await request(app).get("/api/platos")).body[0].porcionesDisponibles).toBe(3);

    // Intentar cancelar de nuevo falla con 409
    const repetir = await request(app).post(`/api/pedidos/${creado.body.id}/cancelar`);
    expect(repetir.status).toBe(409);
  });

  it("responde 400 para datos inválidos y 404 para entidades inexistentes", async () => {
    const app = createApp(crearDatosPrueba());

    expect((await request(app).post("/api/pedidos").send({ tipo: "MESA", mesaId: 1, items: [] })).status).toBe(400);
    expect((await request(app).post("/api/pedidos").send({ tipo: "OTRO", items: [{ platoId: 1, cantidad: 1 }] })).status).toBe(400);
    expect((await request(app).post("/api/pedidos").send({ tipo: "MESA", items: [{ platoId: 1, cantidad: 1 }] })).status).toBe(400);
    expect((await request(app).post("/api/pedidos").send({ tipo: "DOMICILIO", items: [{ platoId: 1, cantidad: 1 }] })).status).toBe(400);

    const sinMesa = await request(app)
      .post("/api/pedidos")
      .send({ tipo: "MESA", mesaId: 999, items: [{ platoId: 1, cantidad: 1 }] });
    expect(sinMesa.status).toBe(404);
    expect(sinMesa.body.error.codigo).toBe("MESA_NO_ENCONTRADA");

    const sinPlato = await request(app)
      .post("/api/pedidos")
      .send({ tipo: "MESA", mesaId: 1, items: [{ platoId: 999, cantidad: 1 }] });
    expect(sinPlato.status).toBe(404);
    expect(sinPlato.body.error.codigo).toBe("PLATO_NO_ENCONTRADO");

    const pedidoInexistente = await request(app).get("/api/pedidos/no-existe");
    expect(pedidoInexistente.status).toBe(404);
  });
});

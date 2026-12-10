import { randomUUID } from "node:crypto";
import type { PedidoIdGeneratorPort } from "../../../application/ports/out/PedidoIdGeneratorPort.js";

export class CryptoPedidoIdGenerator implements PedidoIdGeneratorPort {
  next(): string {
    return randomUUID();
  }
}

/** Error de aplicación para datos de entrada ausentes o con formato inválido. */
export class InvalidPedidoInputError extends Error {
  public readonly code = "DATOS_INVALIDOS";

  constructor(message: string) {
    super(message);
    this.name = "InvalidPedidoInputError";
  }
}

// Error cuando los datos que llegan al caso de uso vienen incompletos o mal escritos.
export class InvalidPedidoInputError extends Error {
  public readonly code = "DATOS_INVALIDOS";

  constructor(message: string) {
    super(message);
    this.name = "InvalidPedidoInputError";
  }
}

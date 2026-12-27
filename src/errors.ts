export type ShopErrorCode =
  | "not_found"
  | "forbidden"
  | "sign_in"
  | "invalid"
  | "conflict"
  | "payment_failed"
  | "empty_cart"
  | "busy"
  | "unavailable";

/** A refusal the shopper can act on; its message is shown as it is. */
export class ShopError extends Error {
  constructor(
    readonly code: ShopErrorCode,
    message: string,
  ) {
    super(message);
  }
}

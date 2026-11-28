import { createHash } from "node:crypto";

export type Purchase = {
  id: string;
  user_id: string;
  provider_order_id: string;
  total_paise: number;
  status: string;
  created_at: string;
  billing_snapshot: { gst?: boolean; gstin?: string | null };
};
export type PaymentConfirmation = {
  providerOrderId: string;
  paymentId: string;
  amountPaise: number;
  currency: "INR";
  status: string;
  paidAt: string | null;
};
export type RefundRequest = {
  id: string;
  order_id: string;
  provider_reference: string;
  state: string;
};
export interface CommerceStore {
  order(id: string): Promise<Purchase>;
  payment(event: PaymentConfirmation, hash: string): Promise<void>;
  terminal(id: string, status: "failed" | "cancelled"): Promise<void>;
  refund(reference: string): Promise<RefundRequest>;
  refundState(reference: string, orderId: string, amount: number, state: string): Promise<void>;
}
export const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

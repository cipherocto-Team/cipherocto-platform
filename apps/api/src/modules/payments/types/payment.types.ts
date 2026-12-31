export type CapturedPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
};

export type RecurringEvent = { providerSubscriptionId: string } & (
  | { type: "charged"; payment: CapturedPayment }
  | { type: "authorised" | "failed" | "stopped" }
);

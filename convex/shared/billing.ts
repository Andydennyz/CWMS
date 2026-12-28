export const BILLING_PAYMENT_METHODS = {
  cash: "Cash",
  mpesa: "M-Pesa",
  bank: "Bank transfer",
  card: "Card",
  paystack: "Paystack",
} as const;

export type BillingPaymentMethod = keyof typeof BILLING_PAYMENT_METHODS;

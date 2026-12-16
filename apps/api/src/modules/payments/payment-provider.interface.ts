export interface CreatePaymentUrlInput {
  paymentId: string;
  orderId: string;
  orderCode: string;
  amount: number;
  clientIp: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface VerifyCallbackResult {
  valid: boolean;
  paymentId?: string;
  amount?: number;
  responseCode?: string;
  transactionStatus?: string;
  transactionNo?: string;
}

export interface PaymentProvider {
  createPaymentUrl(input: CreatePaymentUrlInput): string | null;
  verifyCallback(query: Record<string, unknown>): VerifyCallbackResult;
}

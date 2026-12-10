import { Injectable } from '@nestjs/common';
import {
  CreatePaymentUrlInput,
  PaymentProvider,
  VerifyCallbackResult,
} from './payment-provider.interface';

@Injectable()
export class CodProvider implements PaymentProvider {
  createPaymentUrl(_input: CreatePaymentUrlInput): string | null {
    return null;
  }

  verifyCallback(_query: Record<string, unknown>): VerifyCallbackResult {
    return { valid: false };
  }
}

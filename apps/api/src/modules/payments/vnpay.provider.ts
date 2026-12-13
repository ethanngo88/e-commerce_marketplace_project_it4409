import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  CreatePaymentUrlInput,
  PaymentProvider,
  VerifyCallbackResult,
} from './payment-provider.interface';

const DEFAULT_VNPAY_PAYMENT_URL =
  'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
const DEFAULT_VNPAY_RETURN_URL = 'http://localhost:3000/checkout/result';
export const DEV_VNPAY_TMN_CODE = 'DEVTMNCODE';
export const DEV_VNPAY_HASH_SECRET = 'DEV_ONLY_VNPAY_HASH_SECRET_32_CHARS_01';

const GMT7_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Chuẩn hóa chuỗi query/param theo đúng đặc tả VNPay 2.1.0:
 * encodeURIComponent và thay `%20` bằng `+`.
 */
export function vnpayEncode(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, '+');
}

/**
 * Ký tham số VNPay bằng HMAC-SHA512 theo thứ tự key tăng dần,
 * loại bỏ `vnp_SecureHash`, `vnp_SecureHashType` và các giá trị rỗng.
 */
export function signVnpayParams(
  params: Record<string, unknown>,
  hashSecret: string,
): string {
  const entries = Object.keys(params)
    .filter((key) => {
      if (
        !key.startsWith('vnp_') ||
        key === 'vnp_SecureHash' ||
        key === 'vnp_SecureHashType'
      ) {
        return false;
      }
      const val = params[key];
      return val !== undefined && val !== null && String(val) !== '';
    })
    .sort()
    .map((key) => `${vnpayEncode(key)}=${vnpayEncode(String(params[key]))}`);

  const signData = entries.join('&');
  return crypto
    .createHmac('sha512', hashSecret)
    .update(Buffer.from(signData, 'utf-8'))
    .digest('hex');
}

/**
 * Định dạng thời gian theo múi giờ Asia/Ho_Chi_Minh (UTC+7) dạng YYYYMMDDHHmmss.
 */
export function formatVnpayDateGmt7(date: Date): string {
  const gmt7 = new Date(date.getTime() + GMT7_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    gmt7.getUTCFullYear(),
    pad(gmt7.getUTCMonth() + 1),
    pad(gmt7.getUTCDate()),
    pad(gmt7.getUTCHours()),
    pad(gmt7.getUTCMinutes()),
    pad(gmt7.getUTCSeconds()),
  ].join('');
}

/**
 * Chuẩn hóa địa chỉ IP về IPv4 cho tham số `vnp_IpAddr` của VNPay.
 */
export function normalizeVnpayIp(ip: string | undefined): string {
  if (!ip) {
    return '127.0.0.1';
  }
  const trimmed = ip.trim();
  if (!trimmed || trimmed === '::1') {
    return '127.0.0.1';
  }
  const stripped = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(stripped)) {
    return stripped;
  }
  return '127.0.0.1';
}

function readOptionalConfig(
  config: ConfigService,
  key: string,
): string | undefined {
  const fromConfig = config.get<string>(key);
  const raw =
    fromConfig !== undefined && fromConfig !== null
      ? String(fromConfig)
      : process.env[key];
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

@Injectable()
export class VnpayProvider implements PaymentProvider {
  private readonly tmnCode: string;
  private readonly hashSecret: string;
  private readonly paymentUrl: string;
  private readonly returnUrl: string;

  constructor(private readonly config: ConfigService) {
    const nodeEnv = readOptionalConfig(config, 'NODE_ENV') ?? 'development';
    const tmnCode = readOptionalConfig(config, 'VNPAY_TMN_CODE');
    const hashSecret = readOptionalConfig(config, 'VNPAY_HASH_SECRET');

    if (nodeEnv === 'production' && (!tmnCode || !hashSecret)) {
      throw new Error(
        'VNPAY_TMN_CODE and VNPAY_HASH_SECRET must be configured in production',
      );
    }

    // Mặc định của VNPAY_RETURN_URL trỏ về localhost: nếu production bỏ trống
    // thì khách thanh toán xong sẽ bị đưa tới một địa chỉ không tồn tại.
    const configuredReturnUrl = readOptionalConfig(config, 'VNPAY_RETURN_URL');
    if (nodeEnv === 'production' && !configuredReturnUrl) {
      throw new Error('VNPAY_RETURN_URL must be configured in production');
    }

    this.tmnCode = tmnCode ?? DEV_VNPAY_TMN_CODE;
    this.hashSecret = hashSecret ?? DEV_VNPAY_HASH_SECRET;
    this.paymentUrl =
      readOptionalConfig(config, 'VNPAY_PAYMENT_URL') ??
      DEFAULT_VNPAY_PAYMENT_URL;
    this.returnUrl = configuredReturnUrl ?? DEFAULT_VNPAY_RETURN_URL;
  }

  getHashSecret(): string {
    return this.hashSecret;
  }

  getTmnCode(): string {
    return this.tmnCode;
  }

  createPaymentUrl(input: CreatePaymentUrlInput): string {
    const params: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: input.paymentId,
      vnp_OrderInfo: `Thanh toan don hang ${input.orderCode}`,
      vnp_OrderType: 'other',
      vnp_Amount: String(input.amount * 100),
      vnp_ReturnUrl: this.returnUrl,
      vnp_IpAddr: normalizeVnpayIp(input.clientIp),
      vnp_CreateDate: formatVnpayDateGmt7(input.createdAt),
      vnp_ExpireDate: formatVnpayDateGmt7(input.expiresAt),
    };

    const secureHash = signVnpayParams(params, this.hashSecret);
    const queryParts = Object.keys(params)
      .sort()
      .map((key) => `${vnpayEncode(key)}=${vnpayEncode(params[key])}`);
    queryParts.push(`vnp_SecureHash=${vnpayEncode(secureHash)}`);

    const separator = this.paymentUrl.includes('?') ? '&' : '?';
    return `${this.paymentUrl}${separator}${queryParts.join('&')}`;
  }

  verifyCallback(query: Record<string, unknown>): VerifyCallbackResult {
    const rawSecureHash = query.vnp_SecureHash;
    if (typeof rawSecureHash !== 'string' || rawSecureHash.trim() === '') {
      return { valid: false };
    }

    const expectedHash = signVnpayParams(query, this.hashSecret);
    const actualBuf = Buffer.from(rawSecureHash.trim().toLowerCase(), 'utf-8');
    const expectedBuf = Buffer.from(expectedHash.toLowerCase(), 'utf-8');

    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return { valid: false };
    }

    const amountRaw = Number(query.vnp_Amount);
    const paymentId =
      typeof query.vnp_TxnRef === 'string'
        ? query.vnp_TxnRef.trim()
        : undefined;
    const responseCode =
      typeof query.vnp_ResponseCode === 'string'
        ? query.vnp_ResponseCode.trim()
        : undefined;
    const transactionStatus =
      typeof query.vnp_TransactionStatus === 'string'
        ? query.vnp_TransactionStatus.trim()
        : undefined;
    const transactionNo =
      typeof query.vnp_TransactionNo === 'string'
        ? query.vnp_TransactionNo.trim()
        : undefined;

    return {
      valid: true,
      paymentId,
      amount: Number.isFinite(amountRaw) ? amountRaw : undefined,
      responseCode,
      transactionStatus,
      transactionNo,
    };
  }
}

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  CreatePaymentUrlInput,
  PaymentProvider,
  VerifyCallbackResult,
} from './payment-provider.interface';

const DEFAULT_VNPAY_PAYMENT_URL =
  'https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html';
const DEFAULT_VNPAY_RETURN_URL = 'http://localhost:3000/checkout/result';
const DEFAULT_VNPAY_API_URL =
  'https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction';
export const DEV_VNPAY_TMN_CODE = 'DEVTMNCODE';
export const DEV_VNPAY_HASH_SECRET = 'DEV_ONLY_VNPAY_HASH_SECRET_32_CHARS_01';

const GMT7_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Thời gian chờ tối đa một lần gọi querydr; quá hạn thì coi như chưa biết kết quả. */
export const VNPAY_QUERY_TIMEOUT_MS = 5_000;
/**
 * Thời gian chờ một lần gọi refund. Dài hơn querydr: quá hạn thì không biết VNPay đã
 * nhận yêu cầu hay chưa, Admin phải kiểm tra lại bằng tay.
 */
export const VNPAY_REFUND_TIMEOUT_MS = 20_000;
/** Số tiền nhỏ nhất cổng VNPay nhận cho một giao dịch (VND). */
export const VNPAY_MIN_AMOUNT = 5_000;
/** `vnp_IpAddr` của request querydr và refund: địa chỉ máy chủ gọi API. */
const VNPAY_API_SERVER_IP = '127.0.0.1';

/**
 * Các trường của phản hồi querydr theo đúng thứ tự trong chuỗi ký
 * (đặc tả VNPay 2.1.0, mục "Truy vấn kết quả thanh toán").
 */
const QUERYDR_RESPONSE_HASH_FIELDS = [
  'vnp_ResponseId',
  'vnp_Command',
  'vnp_ResponseCode',
  'vnp_Message',
  'vnp_TmnCode',
  'vnp_TxnRef',
  'vnp_Amount',
  'vnp_BankCode',
  'vnp_PayDate',
  'vnp_TransactionNo',
  'vnp_TransactionType',
  'vnp_TransactionStatus',
  'vnp_OrderInfo',
  'vnp_PromotionCode',
  'vnp_PromotionAmount',
] as const;

/** Phản hồi refund có cùng thứ tự trường, trừ hai trường khuyến mãi ở cuối. */
const REFUND_RESPONSE_HASH_FIELDS = QUERYDR_RESPONSE_HASH_FIELDS.slice(0, -2);

/** `vnp_TransactionType` của request refund. */
const REFUND_TYPE_FULL = '02';
const REFUND_TYPE_PARTIAL = '03';
const REFUND_OK = '00';

/**
 * Các mã refund mà VNPay chắc chắn KHÔNG hoàn tiền. Mã nào không có ở đây (94 trùng
 * yêu cầu, 98 timeout, 99 lỗi khác, mã lạ) là chưa rõ kết quả: không được coi là thất
 * bại, vì Admin hoàn lại lần nữa có thể làm khách nhận tiền hai lần.
 */
const REFUND_REJECTED_REASONS: Record<string, string> = {
  '02': 'Tổng tiền hoàn lớn hơn số tiền giao dịch, hoặc mã website không hợp lệ',
  '03': 'Dữ liệu gửi sang không đúng định dạng',
  '04': 'Không được hoàn toàn phần sau khi đã hoàn một phần',
  '13': 'Giao dịch này chỉ được hoàn một phần',
  '91': 'Không tìm thấy giao dịch cần hoàn',
  '93': 'Số tiền hoàn không hợp lệ',
  '95': 'VNPay từ chối hoàn giao dịch này',
  '97': 'Chữ ký không hợp lệ, kiểm tra lại VNPAY_HASH_SECRET',
};
const REFUND_UNKNOWN_REASONS: Record<string, string> = {
  '94': 'VNPay báo đã nhận một yêu cầu hoàn cho giao dịch này và đang xử lý',
  '98': 'VNPay xử lý quá thời gian chờ',
};
/** `vnp_TransactionStatus` của phản hồi refund: giao dịch lỗi / hoàn trả bị từ chối. */
const REFUND_FAILED_STATUSES = new Set(['02', '09']);

/** `vnp_ResponseCode` của querydr: truy vấn thành công / không tìm thấy giao dịch. */
const QUERYDR_OK = '00';
const QUERYDR_NOT_FOUND = '91';

export interface VnpayQueryInput {
  paymentId: string;
  /** Thời điểm tạo payment, trùng `vnp_CreateDate` của URL thanh toán. */
  transactionDate: Date;
}

/**
 * Kết quả querydr. Chỉ `found` là thông tin đáng tin (đã kiểm chữ ký của VNPay);
 * mọi trường hợp khác nghĩa là chưa biết giao dịch ra sao.
 */
export type VnpayQueryResult =
  | { kind: 'disabled' }
  | { kind: 'not_found' }
  | { kind: 'error'; reason: string }
  | {
      kind: 'found';
      /** `vnp_TransactionStatus`: 00 thành công, 01 chưa xong, 02 lỗi, ... */
      transactionStatus: string;
      /** Số tiền đã nhân 100 như `vnp_Amount`. */
      amount: number | undefined;
      transactionNo: string | undefined;
      payload: Record<string, string>;
    };

export interface VnpayRefundInput {
  /** Mã yêu cầu hoàn, duy nhất (tối đa 32 ký tự chữ và số). */
  requestId: string;
  paymentId: string;
  /** Số tiền hoàn lần này và số tiền của giao dịch gốc (VND). */
  amount: number;
  paymentAmount: number;
  /** `vnp_TransactionNo` của giao dịch gốc, nếu có. */
  transactionNo: string | null;
  /** Thời điểm tạo payment, trùng `vnp_CreateDate` của URL thanh toán. */
  transactionDate: Date;
  /** Người thực hiện hoàn tiền phía sàn. */
  createdBy: string;
}

/**
 * Kết quả gọi API refund:
 * - `accepted`: VNPay đã nhận hoàn (đã kiểm chữ ký); tiền về thẻ của khách sau vài ngày.
 * - `rejected`: VNPay chắc chắn không hoàn (đã kiểm chữ ký).
 * - `unknown`: không biết VNPay đã nhận yêu cầu hay chưa (timeout, phản hồi lạ).
 */
export type VnpayRefundResult =
  | { kind: 'disabled' }
  | {
      kind: 'accepted';
      transactionNo: string | undefined;
      responseCode: string;
      payload: Record<string, string>;
    }
  | {
      kind: 'rejected' | 'unknown';
      reason: string;
      responseCode?: string;
      payload?: Record<string, string>;
    };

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
 * Ký chuỗi các giá trị nối bằng `|` bằng HMAC-SHA512, kiểu ký của các API
 * merchant_webapi (querydr, refund). Giá trị thiếu được tính là chuỗi rỗng.
 */
export function signVnpayPipeData(
  values: readonly unknown[],
  hashSecret: string,
): string {
  const data = values
    .map((value) =>
      value === undefined || value === null ? '' : String(value),
    )
    .join('|');
  return crypto
    .createHmac('sha512', hashSecret)
    .update(Buffer.from(data, 'utf-8'))
    .digest('hex');
}

/** So sánh chữ ký hex không phân biệt hoa thường, thời gian hằng định. */
function secureHashEquals(actual: string, expected: string): boolean {
  const actualBuf = Buffer.from(actual.trim().toLowerCase(), 'utf-8');
  const expectedBuf = Buffer.from(expected.toLowerCase(), 'utf-8');
  return (
    actualBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(actualBuf, expectedBuf)
  );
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
  private readonly apiUrl: string;
  /**
   * querydr và refund chỉ chạy khi có khóa VNPay thật: với khóa dev, VNPay luôn từ
   * chối nên gọi đi chỉ tốn thời gian.
   */
  private readonly apiEnabled: boolean;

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
    this.apiUrl =
      readOptionalConfig(config, 'VNPAY_API_URL') ?? DEFAULT_VNPAY_API_URL;
    this.apiEnabled = Boolean(tmnCode && hashSecret);
  }

  /** querydr và refund có chạy không (đã có VNPAY_TMN_CODE và VNPAY_HASH_SECRET). */
  isApiEnabled(): boolean {
    return this.apiEnabled;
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
    if (!secureHashEquals(rawSecureHash, expectedHash)) {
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

  /**
   * Hỏi VNPay trạng thái thật của giao dịch (API querydr), dùng khi IPN chưa
   * tới. Không bao giờ ném lỗi: lỗi mạng, HTTP, chữ ký sai hay mã lỗi của VNPay
   * đều trả về `error` để nơi gọi giữ nguyên trạng thái payment.
   */
  async queryTransaction(input: VnpayQueryInput): Promise<VnpayQueryResult> {
    if (!this.apiEnabled) {
      return { kind: 'disabled' };
    }

    const request = {
      vnp_RequestId: crypto.randomUUID().replace(/-/g, ''),
      vnp_Version: '2.1.0',
      vnp_Command: 'querydr',
      vnp_TmnCode: this.tmnCode,
      vnp_TxnRef: input.paymentId,
      vnp_OrderInfo: `Truy van giao dich ${input.paymentId}`,
      vnp_TransactionDate: formatVnpayDateGmt7(input.transactionDate),
      vnp_CreateDate: formatVnpayDateGmt7(new Date()),
      vnp_IpAddr: VNPAY_API_SERVER_IP,
    };
    const vnp_SecureHash = signVnpayPipeData(
      [
        request.vnp_RequestId,
        request.vnp_Version,
        request.vnp_Command,
        request.vnp_TmnCode,
        request.vnp_TxnRef,
        request.vnp_TransactionDate,
        request.vnp_CreateDate,
        request.vnp_IpAddr,
        request.vnp_OrderInfo,
      ],
      this.hashSecret,
    );

    const response = await this.callMerchantApi(
      { ...request, vnp_SecureHash },
      QUERYDR_RESPONSE_HASH_FIELDS,
      VNPAY_QUERY_TIMEOUT_MS,
    );
    if (!response.ok) {
      return { kind: 'error', reason: response.reason };
    }
    return this.parseQueryResponse(response.fields, input.paymentId);
  }

  /**
   * Yêu cầu VNPay hoàn tiền cho khách (API refund), toàn phần hoặc một phần.
   *
   * Không ném lỗi. Mọi trường hợp không chắc VNPay đã từ chối đều trả `unknown`: nơi
   * gọi phải giữ yêu cầu ở trạng thái chờ chứ không được tự gửi một yêu cầu mới.
   */
  async refundTransaction(input: VnpayRefundInput): Promise<VnpayRefundResult> {
    if (!this.apiEnabled) {
      return { kind: 'disabled' };
    }

    const request = {
      vnp_RequestId: input.requestId,
      vnp_Version: '2.1.0',
      vnp_Command: 'refund',
      vnp_TmnCode: this.tmnCode,
      vnp_TransactionType:
        input.amount === input.paymentAmount
          ? REFUND_TYPE_FULL
          : REFUND_TYPE_PARTIAL,
      vnp_TxnRef: input.paymentId,
      vnp_Amount: String(input.amount * 100),
      vnp_OrderInfo: `Hoan tien giao dich ${input.paymentId}`,
      vnp_TransactionNo: input.transactionNo ?? '',
      vnp_TransactionDate: formatVnpayDateGmt7(input.transactionDate),
      vnp_CreateBy: input.createdBy,
      vnp_CreateDate: formatVnpayDateGmt7(new Date()),
      vnp_IpAddr: VNPAY_API_SERVER_IP,
    };
    const vnp_SecureHash = signVnpayPipeData(
      [
        request.vnp_RequestId,
        request.vnp_Version,
        request.vnp_Command,
        request.vnp_TmnCode,
        request.vnp_TransactionType,
        request.vnp_TxnRef,
        request.vnp_Amount,
        request.vnp_TransactionNo,
        request.vnp_TransactionDate,
        request.vnp_CreateBy,
        request.vnp_CreateDate,
        request.vnp_IpAddr,
        request.vnp_OrderInfo,
      ],
      this.hashSecret,
    );

    const response = await this.callMerchantApi(
      { ...request, vnp_SecureHash },
      REFUND_RESPONSE_HASH_FIELDS,
      VNPAY_REFUND_TIMEOUT_MS,
    );
    if (!response.ok) {
      return {
        kind: 'unknown',
        reason: response.reason,
        responseCode: response.responseCode,
      };
    }
    return this.parseRefundResponse(response.fields, input.paymentId);
  }

  private parseRefundResponse(
    fields: Record<string, string>,
    paymentId: string,
  ): VnpayRefundResult {
    const responseCode = fields.vnp_ResponseCode ?? '';
    const base = { responseCode, payload: fields };

    if (responseCode !== REFUND_OK) {
      const rejected = REFUND_REJECTED_REASONS[responseCode];
      if (rejected) {
        return { kind: 'rejected', reason: rejected, ...base };
      }
      return {
        kind: 'unknown',
        reason:
          REFUND_UNKNOWN_REASONS[responseCode] ??
          `VNPay trả mã ${responseCode || '?'}: ${fields.vnp_Message ?? ''}`,
        ...base,
      };
    }

    if (
      fields.vnp_TxnRef !== paymentId ||
      (fields.vnp_TmnCode && fields.vnp_TmnCode !== this.tmnCode)
    ) {
      return {
        kind: 'unknown',
        reason: 'phản hồi không khớp giao dịch đã gửi',
        ...base,
      };
    }
    if (REFUND_FAILED_STATUSES.has(fields.vnp_TransactionStatus)) {
      return {
        kind: 'rejected',
        reason: `Yêu cầu hoàn bị từ chối (trạng thái ${fields.vnp_TransactionStatus})`,
        ...base,
      };
    }
    return {
      kind: 'accepted',
      transactionNo: fields.vnp_TransactionNo || undefined,
      ...base,
    };
  }

  /**
   * Gọi API merchant_webapi (querydr, refund) và kiểm chữ ký phản hồi. Phản hồi sai
   * chữ ký hoặc lỗi mạng đều trả `ok: false`, không ném lỗi.
   */
  private async callMerchantApi(
    request: Record<string, string>,
    responseHashFields: readonly string[],
    timeoutMs: number,
  ): Promise<
    | { ok: true; fields: Record<string, string> }
    | { ok: false; reason: string; responseCode?: string }
  > {
    let body: unknown;
    try {
      const res = await fetch(this.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        return { ok: false, reason: `HTTP ${res.status}` };
      }
      body = await res.json();
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, reason: 'phản hồi không phải JSON object' };
    }

    // VNPay có thể trả số dưới dạng number; chuỗi ký dùng dạng chuỗi của chúng.
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(
      body as Record<string, unknown>,
    )) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        fields[key] = String(value);
      }
    }

    const signature = fields.vnp_SecureHash;
    if (!signature) {
      // VNPay trả lỗi hệ thống (ví dụ mã 99 "Unexpected error") mà không ký.
      return {
        ok: false,
        reason: `VNPay trả mã ${fields.vnp_ResponseCode ?? '?'} (${fields.vnp_Message ?? 'không có nội dung'}), phản hồi không có chữ ký`,
        responseCode: fields.vnp_ResponseCode,
      };
    }
    const expected = signVnpayPipeData(
      responseHashFields.map((key) => fields[key]),
      this.hashSecret,
    );
    if (!secureHashEquals(signature, expected)) {
      return {
        ok: false,
        reason: `chữ ký phản hồi không hợp lệ (mã ${fields.vnp_ResponseCode ?? '?'})`,
        responseCode: fields.vnp_ResponseCode,
      };
    }
    return { ok: true, fields };
  }

  private parseQueryResponse(
    fields: Record<string, string>,
    paymentId: string,
  ): VnpayQueryResult {
    const responseCode = fields.vnp_ResponseCode;
    if (responseCode === QUERYDR_NOT_FOUND) {
      return { kind: 'not_found' };
    }
    if (responseCode !== QUERYDR_OK) {
      return {
        kind: 'error',
        reason: `VNPay trả mã ${responseCode ?? '?'}: ${fields.vnp_Message ?? ''}`,
      };
    }
    if (fields.vnp_TxnRef !== paymentId) {
      return { kind: 'error', reason: 'vnp_TxnRef không khớp payment' };
    }
    if (fields.vnp_TmnCode && fields.vnp_TmnCode !== this.tmnCode) {
      return { kind: 'error', reason: 'vnp_TmnCode không khớp' };
    }

    const amount = Number(fields.vnp_Amount);
    return {
      kind: 'found',
      transactionStatus: fields.vnp_TransactionStatus ?? '',
      amount: Number.isFinite(amount) ? amount : undefined,
      transactionNo: fields.vnp_TransactionNo,
      payload: fields,
    };
  }
}

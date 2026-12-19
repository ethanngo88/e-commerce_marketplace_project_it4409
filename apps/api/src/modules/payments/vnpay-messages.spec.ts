import { describeVnpayFailure } from './vnpay-messages';

describe('describeVnpayFailure', () => {
  it('should explain known codes and fall back to the raw code', () => {
    expect(describeVnpayFailure('24')).toBe('bạn đã hủy giao dịch');
    expect(describeVnpayFailure('51')).toBe('tài khoản không đủ số dư');
    expect(describeVnpayFailure('88')).toBe('mã lỗi VNPay 88');
  });

  it('should return null when there is no failure', () => {
    expect(describeVnpayFailure('00')).toBeNull();
    expect(describeVnpayFailure(undefined)).toBeNull();
  });
});

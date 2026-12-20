import { HttpStatus } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';

export function orderNotFound(): AppException {
  return new AppException(
    ErrorCode.ORDER_NOT_FOUND,
    'Không tìm thấy đơn hàng',
    HttpStatus.NOT_FOUND,
  );
}

export function invalidTransition(message: string): AppException {
  return new AppException(
    ErrorCode.INVALID_STATUS_TRANSITION,
    message,
    HttpStatus.CONFLICT,
  );
}

export function orderNotPaid(message: string): AppException {
  return new AppException(
    ErrorCode.ORDER_NOT_PAID,
    message,
    HttpStatus.CONFLICT,
  );
}

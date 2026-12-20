import { HttpStatus } from '@nestjs/common';
import { AppException, ErrorCode } from '../errors/error-codes';
import { endOfVnDay, startOfVnDay } from './vn-day';

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RANGE_DAYS = 30;

/** Khoảng thời gian của thống kê và báo cáo; ngày `YYYY-MM-DD` tính theo giờ Việt Nam. */
export function resolveDateRange(
  from?: string,
  to?: string,
  defaultDays = DEFAULT_RANGE_DAYS,
  maxDays?: number,
): { fromDate: Date; toDate: Date } {
  const now = new Date();
  const toDate = to ? parseEndOfDay(to) : now;
  const fromDate = from
    ? parseStartOfDay(from)
    : new Date(toDate.getTime() - defaultDays * DAY_MS);

  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      'Khoảng ngày không hợp lệ',
      HttpStatus.BAD_REQUEST,
    );
  }

  if (fromDate.getTime() > toDate.getTime()) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      'Ngày bắt đầu không được lớn hơn ngày kết thúc',
      HttpStatus.BAD_REQUEST,
      [{ field: 'from', message: 'from không được lớn hơn to' }],
    );
  }

  if (maxDays !== undefined) {
    const diffDays = (toDate.getTime() - fromDate.getTime()) / DAY_MS;
    if (diffDays > maxDays + 1) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        `Khoảng thời gian thống kê tối đa là ${maxDays} ngày`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'to',
            message: `Khoảng thời gian tối đa là ${maxDays} ngày`,
          },
        ],
      );
    }
  }

  return { fromDate, toDate };
}

function parseStartOfDay(input: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(input)
    ? startOfVnDay(input)
    : new Date(input);
}

function parseEndOfDay(input: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(input)
    ? endOfVnDay(input)
    : new Date(input);
}

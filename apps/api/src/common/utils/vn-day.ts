/**
 * Ngày theo giờ Việt Nam (UTC+7, không có giờ mùa hè). Thống kê và báo cáo chia ngày theo
 * giờ này: tính theo UTC thì đơn hoàn tất trước 7 giờ sáng bị cộng vào ngày hôm trước.
 */
export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function toVnIso(date: Date): string {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString();
}

/** `YYYY-MM-DD` theo giờ Việt Nam. */
export function vnDay(date: Date): string {
  return toVnIso(date).slice(0, 10);
}

/** `YYYY-MM-DD HH:mm:ss` theo giờ Việt Nam. */
export function vnTimestamp(date: Date): string {
  return toVnIso(date).replace('T', ' ').slice(0, 19);
}

export function startOfVnDay(day: string): Date {
  return new Date(`${day}T00:00:00.000+07:00`);
}

export function endOfVnDay(day: string): Date {
  return new Date(`${day}T23:59:59.999+07:00`);
}

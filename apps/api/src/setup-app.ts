import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { allowedOrigins } from './common/http/allowed-origins';
import { visitorIpFromProxy } from './common/http/visitor-ip';
import {
  createRequestLogger,
  REQUEST_ID_HEADER,
} from './common/logging/request-logger';
import { SafeInputPipe } from './common/pipes/safe-input.pipe';
import { createValidationPipe } from './common/pipes/validation.pipe';

/**
 * Cấu hình HTTP dùng chung cho server thật (main.ts) và các test tạo app
 * (test e2e, integration test), để test chạy đúng pipeline của server.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);

  app.setGlobalPrefix('api');

  // Lấy IP thật của client sau reverse proxy; ThrottlerGuard đếm request theo IP này.
  app.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS', 0));
  app.use(visitorIpFromProxy(config.get<string>('PROXY_SHARED_SECRET')));

  // Đặt đầu tiên để request bị chặn ở các bước sau vẫn có mã định danh và dòng log.
  app.use(createRequestLogger());
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: allowedOrigins(config),
    credentials: true,
    // Cho frontend đọc tên file của báo cáo CSV tải về và mã request khi báo lỗi.
    exposedHeaders: ['Content-Disposition', REQUEST_ID_HEADER],
  });

  app.useGlobalPipes(new SafeInputPipe(), createValidationPipe());
}

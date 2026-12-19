import { ConsoleLogger, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './setup-app';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');

  // Production ghi mỗi dòng log là một object JSON để tra cứu được theo requestId,
  // status (NFR-14); development giữ dạng chữ, cũng một dòng mỗi bản ghi, cho dễ đọc.
  app.useLogger(
    new ConsoleLogger({
      json: nodeEnv === 'production',
      compact: true,
      breakLength: Infinity,
    }),
  );

  app.enableShutdownHooks();
  configureApp(app);

  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('E-commerce Marketplace API')
      .setDescription(
        'RESTful API cho nền tảng thương mại điện tử nhiều người bán (IT4409)',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = configService.get<number>('API_PORT', 4000);
  await app.listen(port);
  logger.log(`API running at http://localhost:${port}/api`);
  if (nodeEnv !== 'production') {
    logger.log(`Swagger docs at http://localhost:${port}/api/docs`);
  }
}

void bootstrap();

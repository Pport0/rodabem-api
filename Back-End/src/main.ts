import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { ArquivoGrandeFilter } from './common/filters/arquivo-grande.filter';
import { servirArquivosEstaticos } from './common/arquivos-estaticos';

async function bootstrap() {
  process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error.message);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled Rejection:', reason);
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  servirArquivosEstaticos(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: true,
    }),
  );

  app.useGlobalFilters(new ArquivoGrandeFilter());

  app.enableCors({
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
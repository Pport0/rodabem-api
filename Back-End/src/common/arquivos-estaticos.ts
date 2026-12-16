import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';

/** Prefixo das artes de anúncio. O banco guarda o caminho a partir daqui. */
export const PREFIXO_ESTATICO = '/static';

// O caminho sai de process.cwd(), e não de __dirname: o compilado vai para dist/src/, e subir dois
// níveis de lá levaria a dist/public, que não existe.
export function servirArquivosEstaticos(app: INestApplication) {
  (app as NestExpressApplication).useStaticAssets(join(process.cwd(), 'public'), {
    prefix: PREFIXO_ESTATICO,
    maxAge: '7d', // arte não muda; quando muda, muda o nome do arquivo
    index: false,
    redirect: false,
  });
  return app;
}

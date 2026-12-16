/**
 * Sobe a aplicação para a bancada de carga, com o limitador de requisições neutralizado.
 *
 * Motivo: o limitador conta 10 requisições por minuto por IP. O k6 roda da mesma máquina, então a
 * aplicação inteira enxerga um cliente só e a rodada vira uma medição do limitador, não do sistema.
 * Mil pessoas de verdade chegam por mil endereços e nenhuma delas é barrada.
 *
 * O que é trocado é apenas o armazenamento de contagem do @nestjs/throttler. O resto vem de
 * `configurarComoProducao`, a mesma das suítes e2e: montar o bootstrap à mão aqui já fez a bancada
 * divergir do que vai ao ar.
 *
 *    DATABASE_URL="postgresql://root:root@localhost:5434/rodabem" \
 *    PORT=3100 npx ts-node test/carga/subir-api.ts
 *
 * Nenhuma conclusão sobre capacidade sai daqui: o limitador existe em produção e é, ele próprio,
 * um teto de requisições por cliente.
 */

import { Test } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import { AppModule } from '../../src/app.module';
import { configurarComoProducao, semLimiteDeRequisicoes } from '../e2e.utils';

async function subir() {
  const modulo = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getStorageToken())
    .useValue(semLimiteDeRequisicoes)
    .compile();

  const app = configurarComoProducao(modulo.createNestApplication());

  const porta = Number(process.env.PORT ?? 3100);
  await app.listen(porta);
  console.log(`bancada de carga ouvindo em http://localhost:${porta} (sem limitador)`);
}

subir().catch((erro) => {
  console.error(erro);
  process.exit(1);
});

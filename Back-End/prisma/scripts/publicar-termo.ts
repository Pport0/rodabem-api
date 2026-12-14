/**
 * PUBLICAÇÃO DO TERMO DE USO
 * ─────────────────────────────────────────────────────────────────────────────
 * Execute este script sempre que uma nova versão do termo for aprovada. Ambiente
 * novo não precisa dele: o seed já publica a versão corrente, e sem termo ativo o
 * cadastro não funciona, porque GET /termos/vigente responde 404.
 *
 * PASSO A PASSO:
 *
 * 1. Grave o texto aprovado em prisma/termos/termo-v<versao>.txt, em texto puro.
 *    O aplicativo exibe o conteúdo como está, sem interpretar Markdown nem HTML.
 *
 * 2. Edite as constantes VERSAO e VIGENTE_DESDE abaixo — a data é a que o texto
 *    declara, e é ela que o aplicativo mostra. Atualize também
 *    VERSAO_ATUAL_DO_TERMO e VIGENTE_DESDE_DO_TERMO em prisma/seeds/termo.seed.ts,
 *    para que ambientes novos nasçam com a versão corrente.
 *
 * 3. Rode no ambiente:
 *    npx ts-node prisma/scripts/publicar-termo.ts
 *
 * O script recusa publicar arquivo ausente ou curto demais, recusa alterar o texto
 * de uma versão já publicada (item 7.1 do termo), troca a versão ativa numa única
 * transação e é idempotente.
 *
 * ATENÇÃO — publicar versão nova obriga todo mundo a aceitar de novo:
 *  O middleware bloqueia quem não aceitou a versão ativa, e o aplicativo leva essas
 *  pessoas para a tela de aceite no próximo acesso. Os aceites das versões
 *  anteriores continuam gravados; é assim que se sabe quem leu o quê.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PrismaClient } from '@prisma/client';
import { publicarTermo } from '../seeds/termo.seed';

const prisma = new PrismaClient();

// ─── EDITE AQUI A CADA NOVA VERSÃO ──────────────────────────────────────────

const VERSAO = '1.0';
const VIGENTE_DESDE = new Date('2026-10-28T00:00:00.000Z');

// ────────────────────────────────────────────────────────────────────────────

publicarTermo(VERSAO, prisma, VIGENTE_DESDE)
  .then((r) =>
    console.log(
      r.alterado
        ? `✅ Termo versão ${r.versao} ativo (id=${r.id}, ${r.tamanho} caracteres).`
        : `✅ Versão ${r.versao} já estava publicada e ativa. Nada a fazer.`,
    ),
  )
  .catch((e) => {
    console.error(`❌ ${e.message ?? e}`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

/**
 * EXPURGO DOS ACEITES DE CONTAS EXCLUÍDAS
 * ─────────────────────────────────────────────────────────────────────────────
 * O item 13.2 do termo guarda o registro de aceite por até cinco anos depois da
 * exclusão da conta, para a defesa de direitos. "Até cinco anos" é prazo, não
 * permissão permanente: passado ele, manter o nome, o e-mail e o CPF de quem
 * pediu para sair deixa de ter amparo e vira dado retido sem finalidade.
 *
 * Este script apaga o que venceu. Rode periodicamente no servidor — uma vez por
 * mês já basta, porque o prazo é de anos:
 *
 *    npx ts-node prisma/scripts/expurgar-aceites.ts
 *
 * Para ver o que seria apagado sem apagar nada:
 *
 *    DRY_RUN=1 npx ts-node prisma/scripts/expurgar-aceites.ts
 *
 * Aceites de contas ativas nunca são tocados: eles têm excluidoEm nulo.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PrismaClient } from '@prisma/client';

export const ANOS_DE_GUARDA = 5;

/** Data de corte: aceite de conta excluída antes dela já passou do prazo. */
export function dataDeCorte(agora = new Date()) {
  const corte = new Date(agora);
  corte.setFullYear(corte.getFullYear() - ANOS_DE_GUARDA);
  return corte;
}

export async function expurgarAceitesVencidos(
  db: Pick<PrismaClient, 'aceiteTermo'>,
  opcoes: { simular?: boolean; agora?: Date } = {},
) {
  const corte = dataDeCorte(opcoes.agora);
  const vencidos = { excluidoEm: { not: null, lt: corte } };

  const encontrados = await db.aceiteTermo.count({ where: vencidos });
  if (encontrados === 0 || opcoes.simular) {
    return { corte, encontrados, apagados: 0 };
  }

  const { count } = await db.aceiteTermo.deleteMany({ where: vencidos });
  return { corte, encontrados, apagados: count };
}

if (require.main === module) {
  const prisma = new PrismaClient();

  expurgarAceitesVencidos(prisma, { simular: Boolean(process.env.DRY_RUN) })
    .then(({ corte, encontrados, apagados }) => {
      const dia = corte.toISOString().slice(0, 10);
      if (encontrados === 0) {
        console.log(`✅ Nenhum aceite passou dos ${ANOS_DE_GUARDA} anos de guarda (corte em ${dia}).`);
      } else if (process.env.DRY_RUN) {
        console.log(`🔎 ${encontrados} aceite(s) venceriam o prazo. Nada foi apagado (DRY_RUN).`);
      } else {
        console.log(`🧹 ${apagados} aceite(s) de contas excluídas apagados por vencimento do prazo.`);
      }
    })
    .catch((e) => {
      console.error(e.message ?? e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

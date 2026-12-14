import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const prisma = new PrismaClient();

/** Versão do termo que os ambientes novos nascem com, e a data de vigência que o texto declara. */
export const VERSAO_ATUAL_DO_TERMO = '1.0';
export const VIGENTE_DESDE_DO_TERMO = new Date('2026-10-28T00:00:00.000Z');

/**
 * Publica uma versão do termo e a deixa como única ativa.
 *
 * Idempotente: rodar de novo com o mesmo arquivo não muda nada. Recusa alterar o texto de uma
 * versão já publicada, porque quem aceitou concordou com aquele texto — trocá-lo por baixo
 * esvaziaria o aceite. É o que diz o item 7.1 do próprio termo.
 */
export async function publicarTermo(
  versao = VERSAO_ATUAL_DO_TERMO,
  db = prisma,
  // A tela mostra esta data ao usuario. Deixar o banco carimbar now() faria o aplicativo anunciar
  // o dia em que a linha foi inserida, que nao e a data de vigencia escrita no proprio documento.
  publicadoEm = VIGENTE_DESDE_DO_TERMO,
) {
  const caminho = resolve(__dirname, '..', 'termos', `termo-v${versao}.txt`);

  if (!existsSync(caminho)) {
    throw new Error(`Arquivo do termo não encontrado: ${caminho}`);
  }

  const conteudo = readFileSync(caminho, 'utf-8').trim();
  if (conteudo.length < 500) {
    throw new Error(
      `O texto do termo tem apenas ${conteudo.length} caracteres. Confira se o arquivo não ficou pela metade.`,
    );
  }

  const existente = await db.termoUso.findUnique({ where: { versao } });

  if (existente && existente.conteudo !== conteudo) {
    throw new Error(
      `A versão ${versao} já está publicada com outro texto. O item 7.1 do termo não permite alterar ` +
        'o conteúdo de uma versão publicada: grave um arquivo novo e publique com outro número de versão.',
    );
  }

  if (existente?.ativo) {
    return { versao, id: existente.id, tamanho: conteudo.length, alterado: false };
  }

  const termo = await db.$transaction(async (tx) => {
    await tx.termoUso.updateMany({ where: { ativo: true }, data: { ativo: false } });
    return tx.termoUso.upsert({
      where: { versao },
      create: { versao, conteudo, ativo: true, publicadoEm },
      update: { ativo: true },
    });
  });

  const ativos = await db.termoUso.count({ where: { ativo: true } });
  if (ativos !== 1) {
    throw new Error(`Ficaram ${ativos} termos ativos. Esperado exatamente 1.`);
  }

  return { versao, id: termo.id, tamanho: conteudo.length, alterado: true };
}

export async function seedTermo() {
  const r = await publicarTermo();
  console.log(
    r.alterado
      ? `✅ Termo versão ${r.versao} publicado e ativo (id=${r.id}, ${r.tamanho} caracteres).`
      : `✅ Termo versão ${r.versao} já estava ativo. Nada a fazer.`,
  );
}

/**
 * CONTAS DA BANCADA DO MAESTRO
 * ─────────────────────────────────────────────────────────────────────────────
 * Quase todo fluxo do Maestro precisa de uma conta autenticada para chegar no que
 * ele realmente testa. Criar essa conta pela interface custa cerca de um minuto por
 * fluxo — preencher seis campos, aceitar o termo, esperar o cadastro, entrar. Com 19
 * fluxos nessa situação, são uns 20 minutos de suíte gastos antes de qualquer asserção.
 *
 * Este script semeia as contas direto no banco. Os fluxos passam a entrar com uma conta
 * pronta, e o cadastro pela interface continua coberto pelos fluxos de `cadastro/`, que
 * é onde ele é o assunto.
 *
 *    DATABASE_URL="postgresql://root:root@localhost:5434/rodabem" \
 *    CRYPTO_SECRET="chave-de-bancada-com-32-caracteres-ou-mais" \
 *    npx ts-node test/maestro/semear-contas.ts
 *
 * Rode antes de cada execução da suíte. Os fluxos escrevem nas contas — registram
 * abastecimento, trocam senha, cadastram caminhão — então elas não servem duas vezes.
 * O script apaga e recria, e é essa a razão de ele existir separado do seed normal.
 *
 * As credenciais são determinísticas, derivadas do índice, e o arquivo
 * `.maestro/_comum/conta.js` reproduz a mesma regra para o fluxo montar o login sem
 * consultar o banco. Mexer na regra aqui obriga a mexer lá.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, encrypt } from '../../src/common/utils/crypto.util';

const prisma = new PrismaClient();

const CHAVE = process.env.CRYPTO_SECRET ?? 'chave-de-bancada-com-32-caracteres-ou-mais';
const SENHA = 'senha123';
const MARCA = '@maestro.local';

/** Contas sem caminhão: índices 1..LIMPAS. Com caminhão: COM_CAMINHAO_INICIO em diante. */
const LIMPAS = 40;
const COM_CAMINHAO_INICIO = 51;
const COM_CAMINHAO_FIM = 70;

function digito(parcial: string, pesoInicial: number) {
  let soma = 0;
  for (let i = 0; i < parcial.length; i++) soma += Number(parcial[i]) * (pesoInicial - i);
  const resto = (soma * 10) % 11;
  return resto === 10 || resto === 11 ? 0 : resto;
}

/** Faixa 7xxxxxxxx, que não colide com os CPFs da bancada de carga (0xxxxxxxx). */
export function cpfDoIndice(indice: number) {
  const base = String(700000000 + indice);
  const primeiro = digito(base, 10);
  return `${base}${primeiro}${digito(`${base}${primeiro}`, 11)}`;
}

export const telefoneDoIndice = (i: number) => `62${700000000 + i}`;
export const emailDoIndice = (i: number) => `bancada${i}${MARCA}`;
export const nomeDoIndice = (i: number) => `Bancada ${i}`;

async function limpar() {
  const { count } = await prisma.user.deleteMany({ where: { email: { endsWith: MARCA } } });
  return count;
}

async function termoAtivo() {
  const termo = await prisma.termoUso.findFirst({ where: { ativo: true }, select: { id: true } });
  if (!termo) {
    throw new Error(
      'nenhum termo de uso ativo. Rode antes: npx ts-node prisma/seed.ts',
    );
  }
  return termo;
}

async function main() {
  const termo = await termoAtivo();
  const apagadas = await limpar();

  const senhaHash = await bcrypt.hash(SENHA, 10);
  const indices = [
    ...Array.from({ length: LIMPAS }, (_, i) => i + 1),
    ...Array.from(
      { length: COM_CAMINHAO_FIM - COM_CAMINHAO_INICIO + 1 },
      (_, i) => COM_CAMINHAO_INICIO + i,
    ),
  ];

  for (const indice of indices) {
    const cpf = cpfDoIndice(indice);

    const user = await prisma.user.create({
      data: {
        nome: nomeDoIndice(indice),
        email: emailDoIndice(indice),
        telefone: telefoneDoIndice(indice),
        senhaHash,
        cpfEncrypted: encrypt(cpf, CHAVE),
        cpfHash: createHash(cpf),
        aceitesTermo: { create: { termoId: termo.id, ip: '127.0.0.1' } },
      },
    });

    if (indice >= COM_CAMINHAO_INICIO) {
      // Mesma placa e modelo que os fluxos cadastravam pela interface, para as asserções
      // que procuram "RDB1A23" continuarem valendo sem alteração.
      await prisma.caminhao.create({
        data: {
          userId: user.id,
          placa: 'RDB1A23',
          modelo: 'Scania R450',
          renavam: String(12345678901 + indice),
          numeroEixos: 6,
        },
      });
    }
  }

  const comCaminhao = COM_CAMINHAO_FIM - COM_CAMINHAO_INICIO + 1;
  console.log(`🧹 ${apagadas} conta(s) da bancada anterior removida(s).`);
  console.log(`✅ ${LIMPAS} conta(s) sem caminhão (índices 1..${LIMPAS}).`);
  console.log(
    `✅ ${comCaminhao} conta(s) com caminhão RDB1A23 (índices ${COM_CAMINHAO_INICIO}..${COM_CAMINHAO_FIM}).`,
  );
  console.log(`   exemplo: telefone ${telefoneDoIndice(1)} / cpf ${cpfDoIndice(1)} / senha ${SENHA}`);
}

main()
  .catch((erro) => {
    console.error(erro.message ?? erro);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

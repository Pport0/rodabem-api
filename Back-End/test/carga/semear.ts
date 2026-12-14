import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, encrypt } from '../../src/common/utils/crypto.util';

const prisma = new PrismaClient();

export const SENHA_CARGA = 'senha123';
const CHAVE_DE_CIFRA = process.env.CRYPTO_SECRET ?? 'chave-de-bancada-com-32-caracteres-ou-mais';
const MARCA = '@carga.local';

export function cpfValidoDe(indice: number): string {
  if (indice >= 100_000_000) {
    throw new Error(`indice fora da faixa suportada: ${indice}`);
  }

  let base = `${indice}`.padStart(9, '0').slice(-9);

  if (/^(\d)\1{8}$/.test(base)) {
    base = `${(Number(base[0]) + 1) % 10}${base.slice(1)}`;
  }

  const digito = (parcial: string, pesoInicial: number) => {
    let soma = 0;
    for (let i = 0; i < parcial.length; i++) {
      soma += Number(parcial[i]) * (pesoInicial - i);
    }
    const resto = (soma * 10) % 11;
    return resto === 10 || resto === 11 ? 0 : resto;
  };

  const primeiro = digito(base, 10);
  return `${base}${primeiro}${digito(`${base}${primeiro}`, 11)}`;
}

export const emailDe = (i: number) => `carga${i}${MARCA}`;
export const telefoneDe = (i: number) => `62${String(i).padStart(9, '0')}`;

async function limpar() {
  const alvo = { user: { email: { endsWith: MARCA } } };

  await prisma.simulacaoFrete.deleteMany({ where: alvo });
  await prisma.abastecimento.deleteMany({ where: alvo });
  await prisma.documento.deleteMany({ where: alvo });
  await prisma.caminhao.deleteMany({ where: alvo });
  const { count } = await prisma.user.deleteMany({
    where: { email: { endsWith: MARCA } },
  });

  console.log(`removidos ${count} usuarios de carga`);
}

async function semear(quantidade: number) {
  const existentes = await prisma.user.count({
    where: { email: { endsWith: MARCA } },
  });

  if (existentes >= quantidade) {
    console.log(
      `ja existem ${existentes} usuarios de carga; nada a fazer. ` +
        `Use "limpar" para recomecar.`,
    );
    return;
  }

  const senhaHash = await bcrypt.hash(SENHA_CARGA, 10);

  const LOTE = 500;
  let criados = 0;

  for (let inicio = existentes; inicio < quantidade; inicio += LOTE) {
    const fim = Math.min(inicio + LOTE, quantidade);
    const lote = [];

    for (let i = inicio; i < fim; i++) {
      const cpf = cpfValidoDe(i);
      lote.push({
        nome: `Carga ${i}`,
        email: emailDe(i),
        telefone: telefoneDe(i),
        senhaHash,
        cpfEncrypted: encrypt(cpf, CHAVE_DE_CIFRA),
        cpfHash: createHash(cpf),
      });
    }

    const { count } = await prisma.user.createMany({
      data: lote,
      skipDuplicates: true,
    });
    criados += count;
    process.stdout.write(`\r${criados} usuarios semeados`);
  }

  console.log('');

  const total = await prisma.user.count({
    where: { email: { endsWith: MARCA } },
  });

  console.log(`total de usuarios de carga: ${total}`);
  console.log(`primeiro  cpf=${cpfValidoDe(0)} telefone=${telefoneDe(0)}`);
  console.log(
    `ultimo    cpf=${cpfValidoDe(total - 1)} telefone=${telefoneDe(total - 1)}`,
  );
}

// Usuario de carga nasce direto no banco, sem passar pelo cadastro, entao nao tem aceite do termo.
// Sem isso o middleware responde 403 TERMO_PENDENTE em quase toda rota e a rodada mede o bloqueio,
// nao o sistema. Quem se cadastra pela API aceita na mesma transacao do cadastro.
async function registrarAceites() {
  const termo = await prisma.termoUso.findFirst({ where: { ativo: true }, select: { id: true } });

  if (!termo) {
    throw new Error(
      'nenhum termo de uso ativo no banco. Rode antes: npx ts-node prisma/seed.ts',
    );
  }

  const semAceite = await prisma.user.findMany({
    where: { email: { endsWith: MARCA }, aceitesTermo: { none: { termoId: termo.id } } },
    select: { id: true },
  });

  if (semAceite.length === 0) return;

  await prisma.aceiteTermo.createMany({
    data: semAceite.map((u) => ({ userId: u.id, termoId: termo.id, ip: '127.0.0.1' })),
    skipDuplicates: true,
  });

  console.log(`aceites registrados: ${semAceite.length}`);
}

async function main() {
  const argumento = process.argv[2] ?? '5000';

  if (argumento === 'limpar') {
    await limpar();
    return;
  }

  const quantidade = Number(argumento);

  if (!Number.isInteger(quantidade) || quantidade < 1) {
    throw new Error(`quantidade invalida: ${argumento}`);
  }

  await semear(quantidade);
  await registrarAceites();
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

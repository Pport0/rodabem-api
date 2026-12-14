/**
 * Quanto custa excluir a conta de quem acumulou muito?
 *
 * O cenário de k6 (exclusao.js) mede a exclusão de usuários típicos, com umas poucas dezenas de
 * registros, e responde se o custo vem do tamanho das tabelas. Este script responde outra coisa:
 * se o custo cresce junto com o que o próprio usuário acumulou, e se o resultado continua
 * aceitável no extremo.
 *
 * Para cada volume, cria um usuário com caminhão e N simulações, autentica pela API e cronometra
 * o DELETE pelo HTTP de verdade — não pelo Prisma, porque o que interessa é o tempo que a pessoa
 * espera na tela.
 *
 *    DATABASE_URL="postgresql://root:root@localhost:5434/rodabem" \
 *    CRYPTO_SECRET="chave-de-bancada-com-32-caracteres-ou-mais" \
 *    BASE_URL=http://localhost:3100 npx ts-node test/carga/exclusao-escalada.ts
 *
 * Linear com o volume do usuário é o esperado: a cascata apaga as linhas dele. O que seria defeito
 * é crescer mais que linear, ou a transação segurar o banco a ponto de travar quem não tem nada a
 * ver com aquela exclusão.
 */

import { PrismaClient, TipoCarga, TipoCombustivel } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, encrypt } from '../../src/common/utils/crypto.util';
import { cpfValidoDe } from './semear';

const prisma = new PrismaClient();

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3100';
const CHAVE = process.env.CRYPTO_SECRET ?? 'chave-de-bancada-com-32-caracteres-ou-mais';
const SENHA = 'senha123';
const MARCA = '@escalada.local';
const VOLUMES = (process.env.VOLUMES ?? '10,100,1000,5000,20000').split(',').map(Number);

const TIPOS = Object.values(TipoCarga);

async function limpar() {
  await prisma.user.deleteMany({ where: { email: { endsWith: MARCA } } });
}

async function criarUsuarioCom(simulacoes: number, indice: number) {
  const senhaHash = await bcrypt.hash(SENHA, 10);
  const cpf = cpfValidoDe(90_000_000 + indice);

  const user = await prisma.user.create({
    data: {
      nome: `Escalada ${indice}`,
      email: `escalada${indice}${MARCA}`,
      telefone: `63${String(indice).padStart(9, '0')}`,
      senhaHash,
      cpfEncrypted: encrypt(cpf, CHAVE),
      cpfHash: createHash(cpf),
    },
  });

  const caminhao = await prisma.caminhao.create({
    data: {
      userId: user.id,
      placa: `ESC${String(indice).padStart(4, '0')}`,
      modelo: 'FH 460',
      renavam: String(90000000000 + indice),
      numeroEixos: 5,
    },
  });

  const versao = await prisma.versaoAntt.findFirst({ orderBy: { vigenteDesde: 'desc' } });
  if (!versao) throw new Error('nenhuma versao da tabela ANTT. Rode antes: npx ts-node prisma/seed.ts');

  const LOTE = 5000;
  for (let inicio = 0; inicio < simulacoes; inicio += LOTE) {
    const fim = Math.min(inicio + LOTE, simulacoes);
    const lote = [];
    for (let i = inicio; i < fim; i++) {
      const km = 50 + (i % 3000);
      lote.push({
        userId: user.id,
        caminhaoId: caminhao.id,
        versaoAnttId: versao.id,
        origem: `Origem ${i % 500}`,
        destino: `Destino ${i % 500}`,
        distanciaKm: km,
        pedagiosEstimados: 0,
        consumoMedioKmL: 3.5,
        precoCombustivel: 6.2,
        litrosNecessarios: km / 3.5,
        custoCombustivel: (km / 3.5) * 6.2,
        tipoCarga: TIPOS[i % TIPOS.length],
        retornoVazio: i % 3 === 0,
        altoDesempenho: i % 7 === 0,
        valorMinimoAntt: km * 5.1771 + 220.31,
        valorLiquidoEstimado: km * 4.2,
      });
    }
    await prisma.simulacaoFrete.createMany({ data: lote });
  }

  // Lancamentos e abastecimentos entram na mesma cascata; um punhado basta para o caminho existir.
  await prisma.abastecimento.createMany({
    data: Array.from({ length: 20 }, (_, i) => ({
      userId: user.id,
      caminhaoId: caminhao.id,
      dataAbastecimento: new Date(2026, 0, 1 + i),
      totalLitros: 100,
      valorTotal: 620,
      precoPorLitro: 6.2,
      quilometragem: 1000 * (i + 1),
      tipoCombustivel: TipoCombustivel.DIESEL_S10,
    })),
  });

  return { user, telefone: `63${String(indice).padStart(9, '0')}` };
}

async function autenticar(telefone: string) {
  const resposta = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telefone, senha: SENHA }),
  });
  if (!resposta.ok) throw new Error(`login falhou: ${resposta.status} ${await resposta.text()}`);
  return ((await resposta.json()) as { access_token: string }).access_token;
}

async function medirExclusao(id: number, token: string) {
  const inicio = Date.now();
  const resposta = await fetch(`${BASE_URL}/users/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const ms = Date.now() - inicio;
  if (!resposta.ok) throw new Error(`exclusao falhou: ${resposta.status} ${await resposta.text()}`);
  return ms;
}

async function main() {
  await limpar();

  console.log(`\n  API em ${BASE_URL}\n`);
  console.log('  simulacoes   linhas no banco   exclusao      por mil linhas');
  console.log('  ──────────   ───────────────   ──────────    ──────────────');

  for (const [i, volume] of VOLUMES.entries()) {
    const { user, telefone } = await criarUsuarioCom(volume, i);
    const token = await autenticar(telefone);

    // Conferido no banco, nao assumido: medir sem saber quantas linhas existem nao mede nada.
    const linhas =
      (await prisma.simulacaoFrete.count({ where: { userId: user.id } })) +
      (await prisma.abastecimento.count({ where: { userId: user.id } })) +
      (await prisma.caminhao.count({ where: { userId: user.id } })) +
      1;

    const ms = await medirExclusao(user.id, token);
    const porMil = ((ms / linhas) * 1000).toFixed(1);
    console.log(
      `  ${String(volume).padStart(10)}   ${String(linhas).padStart(9)}   ${String(ms).padStart(7)} ms    ${porMil.padStart(10)} ms`,
    );
  }

  const sobrou = await prisma.user.count({ where: { email: { endsWith: MARCA } } });
  console.log(`\n  usuarios da escalada que sobraram: ${sobrou} (esperado 0)\n`);
}

main()
  .catch((erro) => {
    console.error(erro.message ?? erro);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

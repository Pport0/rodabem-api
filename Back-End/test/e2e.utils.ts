import { INestApplication, ValidationPipe } from '@nestjs/common';
import { inflateRawSync } from 'zlib';
import { PrismaService } from '../src/prisma/prisma.service';
import { ArquivoGrandeFilter } from '../src/common/filters/arquivo-grande.filter';
import { servirArquivosEstaticos } from '../src/common/arquivos-estaticos';
import * as request from 'supertest';

/**
 * Deixa a aplicacao de teste igual a que vai ao ar.
 *
 * Espelha o bootstrap do src/main.ts. Cada spec montava o ValidationPipe por conta propria e
 * nenhum registrava o ArquivoGrandeFilter, entao o envio acima do limite respondia uma coisa nos
 * testes e outra em producao. Toda vez que o main.ts ganhar configuracao global, ela entra aqui.
 */
export function configurarComoProducao(app: INestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: true,
    }),
  );
  app.useGlobalFilters(new ArquivoGrandeFilter());
  servirArquivosEstaticos(app);
  return app;
}

// Numero proprio de bancada. Usar "1.0" faria o texto de mentira disputar a versao publicada de
// verdade, e a trava de publicacao recusaria o seed por tentar trocar o conteudo dela.
export const VERSAO_TERMO = '0.0-bancada';

export async function publicarTermoVigente(prisma: PrismaService) {
  const termo = await prisma.termoUso.upsert({
    where: { versao: VERSAO_TERMO },
    create: {
      versao: VERSAO_TERMO,
      conteudo: 'Termo de uso e isencao de responsabilidade para a bancada de testes.',
      ativo: true,
    },
    update: { ativo: true },
  });

  await prisma.termoUso.updateMany({
    where: { id: { not: termo.id } },
    data: { ativo: false },
  });

  return termo;
}

export async function clearDatabase(
  prisma: PrismaService,
  opcoes: { comTermoVigente?: boolean } = {},
) {
  await prisma.simulacaoFrete.deleteMany();
  await prisma.lancamento.deleteMany();
  await prisma.abastecimento.deleteMany();
  await prisma.documento.deleteMany();
  await prisma.arquivoEnviado.deleteMany();
  await prisma.caminhao.deleteMany();
  await prisma.tokenBlackList.deleteMany();
  await prisma.aceiteTermo.deleteMany();
  await prisma.user.deleteMany();
  await prisma.termoUso.deleteMany();
  await prisma.anuncio.deleteMany();
  await prisma.tabelaAntt.deleteMany();
  await prisma.versaoAntt.deleteMany();

  if (opcoes.comTermoVigente !== false) {
    await publicarTermoVigente(prisma);
  }
}

export function buildValidCpf(seed: string): string {
  let base = `${seed}`.replace(/\D/g, '').padStart(9, '0').slice(-9);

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
  const segundo = digito(`${base}${primeiro}`, 11);

  return `${base}${primeiro}${segundo}`;
}

export function buildUserPayload(suffix: string) {
  return {
    nome: `Usuario ${suffix}`,
    email: `usuario.${suffix}@example.com`,
    senha: '123456',
    cpf: buildValidCpf(suffix),
    telefone: `62999${suffix.padStart(6, '0').slice(0, 6)}`,
    termoVersao: VERSAO_TERMO,
  };
}

export async function registerAndLogin(
  app: INestApplication,
  suffix: string,
) {
  const user = buildUserPayload(suffix);

  await request(app.getHttpServer()).post('/users').send(user).expect(201);

  const loginResponse = await request(app.getHttpServer())
    .post('/auth/login')
    .send({
      telefone: user.telefone,
      senha: user.senha,
    })
    .expect(201);

  return {
    user,
    token: loginResponse.body.access_token as string,
  };
}

export function createTruck(
  app: INestApplication,
  token: string,
  overrides: Record<string, unknown> = {},
) {
  return request(app.getHttpServer())
    .post('/caminhao')
    .set('Authorization', `Bearer ${token}`)
    .send({
      placa: 'ABC1D23',
      modelo: 'FH 540',
      renavam: '12345678901',
      numeroEixos: 6,
      ...overrides,
    });
}

export const semLimiteDeRequisicoes = {
  increment: async () => ({
    totalHits: 1,
    timeToExpire: 60,
    isBlocked: false,
    timeToBlockExpire: 0,
  }),
};


/**
 * Abre um ZIP em memoria e devolve o conteudo de cada arquivo como texto.
 *
 * A leitura e pelo DIRETORIO CENTRAL, no fim do arquivo, nunca pelos cabecalhos locais: o archiver
 * compacta em fluxo e, sem saber o tamanho final na hora de escrever o cabecalho local, marca o
 * bit de descritor e deixa os campos de tamanho zerados ali. Quem le o cabecalho local de um ZIP
 * assim acha todo arquivo vazio.
 */
export function lerZip(pacote: Buffer): Record<string, string> {
  const FIM_DO_DIRETORIO = 0x06054b50;
  const ENTRADA_DO_DIRETORIO = 0x02014b50;

  let fim = pacote.length - 22;
  while (fim >= 0 && pacote.readUInt32LE(fim) !== FIM_DO_DIRETORIO) fim--;
  if (fim < 0) throw new Error('Pacote nao e um ZIP: fim do diretorio central nao encontrado.');

  const quantidade = pacote.readUInt16LE(fim + 10);
  let posicao = pacote.readUInt32LE(fim + 16);

  const arquivos: Record<string, string> = {};

  for (let i = 0; i < quantidade; i++) {
    if (pacote.readUInt32LE(posicao) !== ENTRADA_DO_DIRETORIO) {
      throw new Error(`Entrada ${i} do diretorio central com assinatura inesperada.`);
    }

    const compressao = pacote.readUInt16LE(posicao + 10);
    const tamanhoComprimido = pacote.readUInt32LE(posicao + 20);
    const tamanhoNome = pacote.readUInt16LE(posicao + 28);
    const tamanhoExtra = pacote.readUInt16LE(posicao + 30);
    const tamanhoComentario = pacote.readUInt16LE(posicao + 32);
    const inicioLocal = pacote.readUInt32LE(posicao + 42);
    const nome = pacote.toString('utf8', posicao + 46, posicao + 46 + tamanhoNome);

    const nomeLocal = pacote.readUInt16LE(inicioLocal + 26);
    const extraLocal = pacote.readUInt16LE(inicioLocal + 28);
    const inicioDados = inicioLocal + 30 + nomeLocal + extraLocal;
    const dados = pacote.subarray(inicioDados, inicioDados + tamanhoComprimido);

    arquivos[nome] = (compressao === 8 ? inflateRawSync(dados) : dados).toString('utf8');
    posicao += 46 + tamanhoNome + tamanhoExtra + tamanhoComentario;
  }

  return arquivos;
}

/** Quebra um CSV com separador ponto e virgula em linhas de celulas, descartando o BOM. */
export function lerCsv(conteudo: string): string[][] {
  const texto = conteudo.replace(/^\uFEFF/, '').replace(/\r\n?$/, '');
  if (texto === '') return [];

  const linhas: string[][] = [];
  let celulas: string[] = [];
  let atual = '';
  let dentroDeAspas = false;

  for (let i = 0; i < texto.length; i++) {
    const caractere = texto[i];

    if (dentroDeAspas) {
      if (caractere === '"' && texto[i + 1] === '"') { atual += '"'; i++; }
      else if (caractere === '"') dentroDeAspas = false;
      else atual += caractere;
      continue;
    }

    if (caractere === '"') dentroDeAspas = true;
    else if (caractere === ';') { celulas.push(atual); atual = ''; }
    else if (caractere === '\r' && texto[i + 1] === '\n') {
      celulas.push(atual); linhas.push(celulas); celulas = []; atual = ''; i++;
    } else atual += caractere;
  }

  celulas.push(atual);
  linhas.push(celulas);
  return linhas;
}

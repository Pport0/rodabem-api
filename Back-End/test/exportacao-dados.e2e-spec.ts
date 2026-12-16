const mockEnviarEmail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail: mockEnviarEmail }),
}));

import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import {
  CategoriaLancamento,
  TipoCarga,
  TipoCombustivel,
  TipoLancamento,
} from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  VERSAO_TERMO,
  clearDatabase,
  configurarComoProducao,
  createTruck,
  lerCsv,
  lerZip,
  registerAndLogin,
  semLimiteDeRequisicoes,
} from './e2e.utils';

describe('Exportacao dos dados do titular (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getStorageToken())
      .useValue(semLimiteDeRequisicoes)
      .compile();

    app = moduleFixture.createNestApplication();
    configurarComoProducao(app);
    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    mockEnviarEmail.mockReset();
    mockEnviarEmail.mockResolvedValue({ messageId: 'id-de-teste' });
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  const pedirCopia = (token?: string) => {
    const pedido = request(app.getHttpServer()).post('/users/me/exportar');
    return token ? pedido.set('Authorization', `Bearer ${token}`) : pedido;
  };

  const envioPara = (email: string) =>
    [...mockEnviarEmail.mock.calls]
      .reverse()
      .find(([mensagem]) => mensagem?.to === email)?.[0];

  const pacoteEnviadoPara = (email: string) => {
    const mensagem = envioPara(email);
    const anexo = mensagem?.attachments?.[0];
    return { mensagem, anexo, arquivos: lerZip(anexo.content as Buffer) };
  };

  /** Cabecalho e linhas de uma planilha do pacote, ja sem o BOM. */
  const planilha = (arquivos: Record<string, string>, nome: string) => {
    const [cabecalho, ...linhas] = lerCsv(arquivos[nome]);
    return { cabecalho, linhas };
  };

  const versaoVigenteAntt = async () => {
    const existente = await prisma.versaoAntt.findFirst({
      where: { resolucao: 'Res. de teste' },
    });
    if (existente) return existente.id;

    const criada = await prisma.versaoAntt.create({
      data: {
        resolucao: 'Res. de teste',
        vigenteDesde: new Date(Date.now() - 1000),
        vigenteAte: null,
      },
    });
    return criada.id;
  };

  // Uma conta com um registro de cada conjunto que o titular produz no aplicativo. O caminhao
  // entra pela API; o resto e semeado, porque o caminho de criacao de cada um ja tem suite propria
  // e aqui o que esta em julgamento e a copia, nao o cadastro.
  const contaComHistorico = async (sufixo: string) => {
    const dono = await registerAndLogin(app, sufixo);
    await createTruck(app, dono.token, { numeroEixos: 6 }).expect(201);

    const usuario = await prisma.user.findUniqueOrThrow({
      where: { email: dono.user.email },
    });
    const caminhao = await prisma.caminhao.findUniqueOrThrow({
      where: { userId: usuario.id },
    });

    await prisma.documento.create({
      data: {
        nome: 'CNH',
        numero: `cnh-${sufixo}`,
        dataEmissao: new Date('2024-01-10T00:00:00.000Z'),
        dataVencimento: new Date('2029-01-10T00:00:00.000Z'),
        arquivoUrl: `https://res.cloudinary.com/rodabem/cnh-${sufixo}.pdf`,
        publicId: `rodabem/cnh-${sufixo}`,
        userId: usuario.id,
      },
    });

    await prisma.abastecimento.create({
      data: {
        precoPorLitro: 6.29,
        totalLitros: 120,
        valorTotal: 754.8,
        quilometragem: 481_200,
        tipoCombustivel: TipoCombustivel.DIESEL_S10,
        localDescricao: `Posto do sufixo ${sufixo}`,
        userId: usuario.id,
        caminhaoId: caminhao.id,
      },
    });

    await prisma.simulacaoFrete.create({
      data: {
        origem: 'Goiania, GO',
        destino: 'Belem, PA',
        distanciaKm: 1250.5,
        pedagiosEstimados: 180.4,
        consumoMedioKmL: 12,
        precoCombustivel: 6.29,
        litrosNecessarios: 104.21,
        custoCombustivel: 655.48,
        tipoCarga: TipoCarga.GERAL,
        valorMinimoAntt: 6471.46,
        valorLiquidoEstimado: 5635.58,
        userId: usuario.id,
        caminhaoId: caminhao.id,
        versaoAnttId: await versaoVigenteAntt(),
      },
    });

    await prisma.lancamento.create({
      data: {
        tipo: TipoLancamento.DESPESA,
        categoria: CategoriaLancamento.PEDAGIO,
        valor: 180.4,
        descricao: `Pedagio do sufixo ${sufixo}`,
        userId: usuario.id,
        caminhaoId: caminhao.id,
      },
    });

    return { ...dono, usuario, caminhao };
  };

  it('deve recusar o pedido de copia sem autenticacao, porque o dado e do titular', async () => {
    await pedirCopia().expect(401);
    expect(mockEnviarEmail).not.toHaveBeenCalled();
  });

  it('deve enviar a copia dos dados para o e-mail do cadastro', async () => {
    const dono = await contaComHistorico('600010');

    const resposta = await pedirCopia(dono.token).expect(201);

    expect(resposta.body.message).toContain(dono.user.email);

    const { mensagem, anexo, arquivos } = pacoteEnviadoPara(dono.user.email);
    expect(mensagem.to).toBe(dono.user.email);
    expect(anexo.contentType).toBe('application/zip');
    expect(anexo.filename).toMatch(/^rodabem-dados-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(Object.keys(arquivos).sort()).toEqual([
      'abastecimentos.csv',
      'caminhao.csv',
      'cadastro.csv',
      'documentos.csv',
      'lancamentos.csv',
      'leia-me.txt',
      'simulacoes-frete.csv',
      'termos-aceitos.csv',
    ].sort());
  });

  it('deve levar na copia todo registro que o titular produziu no aplicativo', async () => {
    const dono = await contaComHistorico('600011');

    await pedirCopia(dono.token).expect(201);

    const { arquivos } = pacoteEnviadoPara(dono.user.email);

    const cadastro = planilha(arquivos, 'cadastro.csv');
    expect(cadastro.linhas).toHaveLength(1);
    expect(cadastro.linhas[0]).toEqual([
      dono.user.nome,
      dono.user.cpf,
      dono.user.email,
      dono.user.telefone,
      expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}/),
      '30',
      'Gratuito',
    ]);

    expect(planilha(arquivos, 'caminhao.csv').linhas[0].slice(0, 3)).toEqual([
      'ABC1D23',
      'FH 540',
      '12345678901',
    ]);

    const documentos = planilha(arquivos, 'documentos.csv');
    expect(documentos.linhas).toHaveLength(1);
    expect(documentos.linhas[0].slice(0, 4)).toEqual([
      'CNH',
      'cnh-600011',
      '10/01/2024',
      '10/01/2029',
    ]);
    expect(documentos.linhas[0]).toContain(
      'https://res.cloudinary.com/rodabem/cnh-600011.pdf',
    );

    const abastecimentos = planilha(arquivos, 'abastecimentos.csv');
    expect(abastecimentos.linhas).toHaveLength(1);
    expect(abastecimentos.linhas[0].slice(1, 6)).toEqual([
      'Diesel S10',
      '120,000',
      '6,290',
      '754,80',
      '481200',
    ]);

    const simulacoes = planilha(arquivos, 'simulacoes-frete.csv');
    expect(simulacoes.linhas).toHaveLength(1);
    expect(simulacoes.linhas[0].slice(1, 6)).toEqual([
      'Goiania, GO',
      'Belem, PA',
      '1.250,5',
      'Geral',
      'Não',
    ]);
    // A resolucao da ANTT entra por extenso: o identificador da versao nao diz nada fora daqui.
    expect(simulacoes.linhas[0]).toContain('Res. de teste');

    const lancamentos = planilha(arquivos, 'lancamentos.csv');
    expect(lancamentos.linhas).toHaveLength(1);
    expect(lancamentos.linhas[0].slice(1, 5)).toEqual([
      'Despesa',
      'Pedágio',
      '180,40',
      'Pedagio do sufixo 600011',
    ]);

    const termos = planilha(arquivos, 'termos-aceitos.csv');
    expect(termos.linhas).toHaveLength(1);
    expect(termos.linhas[0][0]).toBe(VERSAO_TERMO);
  });

  it('deve trazer uma planilha de cada conjunto mesmo na conta que ainda nao tem registro', async () => {
    // Planilha ausente faria o titular achar que o aplicativo guarda algo que ele nao ve. Vazia,
    // com o cabecalho, diz o que existe e que esta sem registro.
    const recemCriado = await registerAndLogin(app, '600017');

    await pedirCopia(recemCriado.token).expect(201);

    const { arquivos } = pacoteEnviadoPara(recemCriado.user.email);

    for (const nome of ['caminhao.csv', 'documentos.csv', 'abastecimentos.csv',
      'simulacoes-frete.csv', 'lancamentos.csv']) {
      const { cabecalho, linhas } = planilha(arquivos, nome);
      expect(cabecalho.length).toBeGreaterThan(1);
      expect(linhas).toEqual([]);
    }

    expect(planilha(arquivos, 'cadastro.csv').linhas).toHaveLength(1);
  });

  it('nao deve levar na copia nenhum registro de outro titular', async () => {
    const dono = await contaComHistorico('600012');
    await contaComHistorico('600013');

    await pedirCopia(dono.token).expect(201);

    const { arquivos } = pacoteEnviadoPara(dono.user.email);
    const pacoteInteiro = Object.values(arquivos).join('\n');

    expect(pacoteInteiro).toContain('600012');
    expect(pacoteInteiro).not.toContain('600013');
    for (const nome of ['documentos.csv', 'abastecimentos.csv', 'simulacoes-frete.csv',
      'lancamentos.csv']) {
      expect(planilha(arquivos, nome).linhas).toHaveLength(1);
    }
  });

  it('nao deve levar na copia a senha nem os dados internos de autenticacao', async () => {
    const dono = await contaComHistorico('600014');

    await pedirCopia(dono.token).expect(201);

    const { arquivos } = pacoteEnviadoPara(dono.user.email);
    const pacoteInteiro = Object.values(arquivos).join('\n');

    expect(pacoteInteiro).not.toContain('$2b$');
    expect(planilha(arquivos, 'cadastro.csv').cabecalho).toEqual([
      'Nome',
      'CPF',
      'E-mail',
      'Telefone',
      'Cadastrado em',
      'Antecedência dos alertas (dias)',
      'Plano',
    ]);
  });

  it('nao deve levar na copia os identificadores internos do banco', async () => {
    // Chave do nosso banco nao significa nada em outro servico, e e so ruido para quem abre a
    // planilha. Onde o identificador era a unica ligacao, entra o dado: a placa do veiculo no
    // documento, e a resolucao por extenso na simulacao.
    const dono = await contaComHistorico('600018');

    await pedirCopia(dono.token).expect(201);

    const { arquivos } = pacoteEnviadoPara(dono.user.email);

    for (const [nome, conteudo] of Object.entries(arquivos)) {
      if (!nome.endsWith('.csv')) continue;
      const [cabecalho] = lerCsv(conteudo);
      for (const coluna of cabecalho) {
        expect(coluna).not.toMatch(/\bid\b|identificador/i);
      }
    }

    expect(planilha(arquivos, 'documentos.csv').cabecalho).toContain('Do veículo (placa)');
    expect(planilha(arquivos, 'simulacoes-frete.csv').cabecalho).toContain(
      'Resolução ANTT aplicada',
    );
  });

  it('deve atender o pedido de copia mesmo com termo pendente, que e direito do titular', async () => {
    const dono = await contaComHistorico('600015');

    await prisma.termoUso.updateMany({ data: { ativo: false } });
    await prisma.termoUso.create({
      data: { versao: '0.2-bancada', conteudo: 'Nova versao da bancada.', ativo: true },
    });

    await pedirCopia(dono.token).expect(201);

    expect(envioPara(dono.user.email)).toBeDefined();
  });

  it('deve avisar que o envio falhou quando o servidor de e-mail esta fora', async () => {
    const dono = await contaComHistorico('600016');
    mockEnviarEmail.mockRejectedValue(new Error('conexao recusada pelo SMTP'));

    const resposta = await pedirCopia(dono.token).expect(503);

    expect(resposta.body.message).toContain('Tente novamente');

    const continuaIntacto = await prisma.user.count({ where: { id: dono.usuario.id } });
    expect(continuaIntacto).toBe(1);
  });
});

describe('Limite de pedidos de copia dos dados (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarComoProducao(app);
    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
    await clearDatabase(prisma);
    mockEnviarEmail.mockReset();
    mockEnviarEmail.mockResolvedValue({ messageId: 'id-de-teste' });
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  it('deve recusar o pedido repetido, porque cada copia le a base inteira e dispara um e-mail', async () => {
    const dono = await registerAndLogin(app, '600020');

    let ultimaResposta = 0;

    for (let i = 0; i < 10; i++) {
      const resposta = await request(app.getHttpServer())
        .post('/users/me/exportar')
        .set('Authorization', `Bearer ${dono.token}`);

      ultimaResposta = resposta.status;
      if (resposta.status === 429) break;
    }

    expect(ultimaResposta).toBe(429);
  });
});

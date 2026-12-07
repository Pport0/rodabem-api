import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  clearDatabase,
  createTruck,
  registerAndLogin,
  semLimiteDeRequisicoes,
} from './e2e.utils';

describe('Lancamentos financeiros (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let tokenSemCaminhao: string;
  let caminhaoId: number;
  let userId: number;

  const comToken = (t: string) => ({ Authorization: `Bearer ${t}` });

  const criar = (body: Record<string, unknown>, t = token) =>
    request(app.getHttpServer()).post('/lancamentos').set(comToken(t)).send(body);

  const receitaDeFrete = { tipo: 'RECEITA', categoria: 'FRETE', valor: 1500 };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getStorageToken())
      .useValue(semLimiteDeRequisicoes)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        stopAtFirstError: true,
      }),
    );
    await app.init();
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);

    const dono = await registerAndLogin(app, '810001');
    token = dono.token;
    const vizinho = await registerAndLogin(app, '810002');
    tokenSemCaminhao = vizinho.token;

    await createTruck(app, token, { placa: 'LAN1D23' });
    const caminhao = await prisma.caminhao.findFirst({ where: { placa: 'LAN1D23' } });
    caminhaoId = caminhao!.id;
    userId = caminhao!.userId;
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  const semear = (dados: {
    tipo: string;
    categoria: string;
    valor: number;
    data: Date;
    descricao?: string;
  }) =>
    prisma.lancamento.create({
      data: {
        tipo: dados.tipo as never,
        categoria: dados.categoria as never,
        valor: dados.valor,
        descricao: dados.descricao ?? null,
        data: dados.data,
        userId,
        caminhaoId,
      },
    });

  describe('POST /lancamentos', () => {
    it('deve registrar uma receita de frete', async () => {
      const resposta = await criar({ ...receitaDeFrete, descricao: 'Anapolis-Santos' }).expect(201);

      expect(resposta.body.tipo).toBe('RECEITA');
      expect(resposta.body.categoria).toBe('FRETE');
      expect(Number(resposta.body.valor)).toBe(1500);
      expect(resposta.body.descricao).toBe('Anapolis-Santos');
    });

    it('deve registrar a data no servidor, nao a enviada pelo cliente', async () => {
      const antes = Date.now();
      const resposta = await criar({ ...receitaDeFrete, data: '2020-01-01T00:00:00.000Z' });

      expect(resposta.status).toBe(400);

      const aceito = await criar(receitaDeFrete).expect(201);
      const gravada = new Date(aceito.body.data).getTime();
      expect(gravada).toBeGreaterThanOrEqual(antes);
      expect(gravada).toBeLessThanOrEqual(Date.now() + 1000);
    });

    it('deve recusar valor igual a zero', async () => {
      await criar({ ...receitaDeFrete, valor: 0 }).expect(400);
    });

    it('deve recusar valor negativo', async () => {
      await criar({ ...receitaDeFrete, valor: -5 }).expect(400);
    });

    it('deve recusar valor com mais de duas casas decimais', async () => {
      await criar({ ...receitaDeFrete, valor: 10.555 }).expect(400);
    });

    it('deve recusar categoria de despesa em lancamento de receita', async () => {
      const resposta = await criar({ tipo: 'RECEITA', categoria: 'PEDAGIO', valor: 10 }).expect(400);

      expect(String(resposta.body.message)).toContain('PEDAGIO');
    });

    it('deve recusar categoria de receita em lancamento de despesa', async () => {
      await criar({ tipo: 'DESPESA', categoria: 'FRETE', valor: 10 }).expect(400);
    });

    it('nao deve aceitar combustivel como categoria, que vem dos abastecimentos', async () => {
      await criar({ tipo: 'DESPESA', categoria: 'COMBUSTIVEL', valor: 10 }).expect(400);
    });

    it('deve recusar descricao acima do limite', async () => {
      await criar({ ...receitaDeFrete, descricao: 'x'.repeat(256) }).expect(400);
    });

    it('deve recusar lancamento de quem nao tem caminhao cadastrado', async () => {
      const resposta = await criar(
        { tipo: 'DESPESA', categoria: 'PEDAGIO', valor: 50 },
        tokenSemCaminhao,
      ).expect(400);

      expect(String(resposta.body.message).toLowerCase()).toContain('caminhão');
    });

    it('deve exigir autenticacao', async () => {
      await request(app.getHttpServer()).post('/lancamentos').send(receitaDeFrete).expect(401);
    });
  });

  describe('Isolamento entre contas', () => {
    it('nao deve listar lancamento de outro usuario', async () => {
      await criar(receitaDeFrete).expect(201);

      const resposta = await request(app.getHttpServer())
        .get('/lancamentos')
        .set(comToken(tokenSemCaminhao))
        .expect(200);

      expect(resposta.body).toHaveLength(0);
    });

    it('nao deve permitir ler, alterar nem excluir lancamento de outro usuario', async () => {
      const { body } = await criar(receitaDeFrete).expect(201);

      await request(app.getHttpServer())
        .get(`/lancamentos/${body.id}`)
        .set(comToken(tokenSemCaminhao))
        .expect(403);
      await request(app.getHttpServer())
        .patch(`/lancamentos/${body.id}`)
        .set(comToken(tokenSemCaminhao))
        .send({ valor: 1 })
        .expect(403);
      await request(app.getHttpServer())
        .delete(`/lancamentos/${body.id}`)
        .set(comToken(tokenSemCaminhao))
        .expect(403);
    });

    it('deve responder 404 para lancamento inexistente', async () => {
      await request(app.getHttpServer())
        .get('/lancamentos/999999')
        .set(comToken(token))
        .expect(404);
    });
  });

  describe('PATCH e DELETE /lancamentos/:id', () => {
    it('deve alterar o valor do proprio lancamento', async () => {
      const { body } = await criar(receitaDeFrete).expect(201);

      const resposta = await request(app.getHttpServer())
        .patch(`/lancamentos/${body.id}`)
        .set(comToken(token))
        .send({ valor: 1800 })
        .expect(200);

      expect(Number(resposta.body.valor)).toBe(1800);
    });

    it('deve recusar troca de tipo que deixa a categoria invalida', async () => {
      const { body } = await criar({ tipo: 'DESPESA', categoria: 'PEDAGIO', valor: 120 }).expect(
        201,
      );

      await request(app.getHttpServer())
        .patch(`/lancamentos/${body.id}`)
        .set(comToken(token))
        .send({ tipo: 'RECEITA' })
        .expect(400);
    });

    it('deve excluir o proprio lancamento', async () => {
      const { body } = await criar(receitaDeFrete).expect(201);

      await request(app.getHttpServer())
        .delete(`/lancamentos/${body.id}`)
        .set(comToken(token))
        .expect(200);

      await request(app.getHttpServer())
        .get(`/lancamentos/${body.id}`)
        .set(comToken(token))
        .expect(404);
    });
  });

  describe('GET /lancamentos/relatorio', () => {
    const dia = (numero: number, hora = 12) =>
      new Date(Date.UTC(2026, 9, numero, hora, 0, 0, 0));

    const semearMesDeOutubro = async () => {
      await semear({ tipo: 'RECEITA', categoria: 'FRETE', valor: 1500, data: dia(5) });
      await semear({ tipo: 'RECEITA', categoria: 'OUTROS', valor: 300, data: dia(8), descricao: 'carreto' });
      await semear({ tipo: 'DESPESA', categoria: 'PEDAGIO', valor: 120, data: dia(10) });
      await semear({ tipo: 'DESPESA', categoria: 'OUTROS', valor: 200, data: dia(12), descricao: 'lavagem' });
      await prisma.abastecimento.create({
        data: {
          precoPorLitro: 6,
          totalLitros: 50,
          valorTotal: 300,
          quilometragem: 100000,
          tipoCombustivel: 'DIESEL_S10',
          dataAbastecimento: dia(15),
          userId,
          caminhaoId,
        },
      });
    };

    const relatorio = (dataInicio: string, dataFim: string) =>
      request(app.getHttpServer())
        .get(`/lancamentos/relatorio?dataInicio=${dataInicio}&dataFim=${dataFim}`)
        .set(comToken(token));

    it('deve somar receitas, despesas com combustivel e saldo do periodo', async () => {
      await semearMesDeOutubro();

      const { body } = await relatorio('2026-10-01', '2026-10-31').expect(200);

      expect(body.totalReceitas).toBe(1800);
      expect(body.totalCombustivel).toBe(300);
      expect(body.totalDespesas).toBe(620);
      expect(body.saldo).toBe(1180);
    });

    it('nao deve somar receita e despesa da mesma categoria no mesmo total', async () => {
      await semearMesDeOutubro();

      const { body } = await relatorio('2026-10-01', '2026-10-31').expect(200);

      expect(body.porCategoria.receitas.OUTROS).toBe(300);
      expect(body.porCategoria.despesas.OUTROS).toBe(200);
    });

    it('cada bloco de categorias deve somar o total do seu tipo', async () => {
      await semearMesDeOutubro();

      const { body } = await relatorio('2026-10-01', '2026-10-31').expect(200);

      const receitas = Object.values(body.porCategoria.receitas as Record<string, number>);
      const despesas = Object.values(body.porCategoria.despesas as Record<string, number>);

      expect(receitas.reduce((a, b) => a + b, 0)).toBe(body.totalReceitas);
      expect(despesas.reduce((a, b) => a + b, 0)).toBe(body.totalDespesas);
    });

    it('deve listar o historico do periodo em ordem cronologica, com o abastecimento junto', async () => {
      await semearMesDeOutubro();

      const { body } = await relatorio('2026-10-01', '2026-10-31').expect(200);

      const datas = body.historico.map((item: { data: string }) => new Date(item.data).getTime());
      expect([...datas].sort((a, b) => a - b)).toEqual(datas);
      expect(body.historico).toHaveLength(5);
      expect(
        body.historico.some(
          (item: { origem: string; categoria: string }) =>
            item.origem === 'abastecimento' && item.categoria === 'COMBUSTIVEL',
        ),
      ).toBe(true);
    });

    it('deve incluir o ultimo dia do periodo quando a data final vem sem hora', async () => {
      await semear({ tipo: 'RECEITA', categoria: 'FRETE', valor: 900, data: dia(31, 10) });

      const { body } = await relatorio('2026-10-01', '2026-10-31').expect(200);

      expect(body.totalReceitas).toBe(900);
      expect(body.historico).toHaveLength(1);
    });

    it('lancamento da noite do ultimo dia deve pertencer ao mes do fuso local', async () => {
      await semear({ tipo: 'RECEITA', categoria: 'FRETE', valor: 700, data: dia(1, 1) });

      const setembro = await relatorio(
        '2026-09-01T00:00:00.000-03:00',
        '2026-09-30T23:59:59.999-03:00',
      ).expect(200);
      const outubro = await relatorio(
        '2026-10-01T00:00:00.000-03:00',
        '2026-10-31T23:59:59.999-03:00',
      ).expect(200);

      expect(setembro.body.totalReceitas).toBe(700);
      expect(outubro.body.totalReceitas).toBe(0);
    });

    it('deve recusar periodo invertido', async () => {
      await relatorio('2026-10-31', '2026-10-01').expect(400);
    });

    it('nao deve trazer lancamento de outro usuario', async () => {
      await semearMesDeOutubro();

      const { body } = await request(app.getHttpServer())
        .get('/lancamentos/relatorio?dataInicio=2026-10-01&dataFim=2026-10-31')
        .set(comToken(tokenSemCaminhao))
        .expect(200);

      expect(body.totalReceitas).toBe(0);
      expect(body.historico).toHaveLength(0);
    });
  });

  describe('Vinculo com o caminhao', () => {
    it('deve bloquear a exclusao do caminhao com lancamento vinculado', async () => {
      await criar(receitaDeFrete).expect(201);

      const resposta = await request(app.getHttpServer())
        .delete('/caminhao')
        .set(comToken(token))
        .expect(400);

      expect(String(resposta.body.message).toLowerCase()).toContain('lançamentos');
    });
  });
});

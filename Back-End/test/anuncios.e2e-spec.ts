import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  clearDatabase,
  configurarComoProducao,
  registerAndLogin,
  semLimiteDeRequisicoes,
} from './e2e.utils';
import { ANUNCIOS_DE_DEMONSTRACAO, seedAnuncios } from '../prisma/seeds/anuncio.seed';

describe('Anuncios (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const DIA = 24 * 60 * 60 * 1000;

  const publicar = (dados: Record<string, unknown>) =>
    prisma.anuncio.create({
      data: {
        espaco: 'HOME_RODAPE',
        anunciante: 'Posto Exemplo',
        imagemUrl: '/static/anuncios/posto-exemplo.png',
        textoAlternativo: 'Posto Exemplo: diesel S-10 na BR-153.',
        ...dados,
      } as never,
    });

  const listar = (token: string, espaco: string) =>
    request(app.getHttpServer())
      .get('/anuncios')
      .query({ espaco })
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getStorageToken())
      .useValue(semLimiteDeRequisicoes).compile();

    app = moduleFixture.createNestApplication();
    configurarComoProducao(app);
    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  it('deve recusar a consulta sem autenticacao', async () => {
    await request(app.getHttpServer())
      .get('/anuncios')
      .query({ espaco: 'HOME_RODAPE' })
      .expect(401);
  });

  it('deve devolver apenas os anuncios do espaco pedido', async () => {
    await publicar({ espaco: 'HOME_RODAPE', anunciante: 'Posto Exemplo' });
    await publicar({ espaco: 'FRETE_RESULTADO', anunciante: 'Seguradora Exemplo' });

    const leitor = await registerAndLogin(app, '700001');
    const resposta = await listar(leitor.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios).toHaveLength(1);
    expect(resposta.body.anuncios[0]).toEqual({
      id: expect.any(Number),
      anunciante: 'Posto Exemplo',
      imagemUrl: '/static/anuncios/posto-exemplo.png',
      textoAlternativo: 'Posto Exemplo: diesel S-10 na BR-153.',
      destinoUrl: null,
    });
  });

  // RNE-14 e item 9.9 do termo: o dado do titular nao escolhe o anuncio.
  it('deve devolver a mesma lista para titulares diferentes', async () => {
    await publicar({ anunciante: 'Posto Exemplo', ordem: 1 });
    await publicar({ anunciante: 'Oficina Modelo', ordem: 2 });

    const primeiro = await registerAndLogin(app, '700002');
    const segundo = await registerAndLogin(app, '700003');

    const umaLista = await listar(primeiro.token, 'HOME_RODAPE').expect(200);
    const outraLista = await listar(segundo.token, 'HOME_RODAPE').expect(200);

    expect(umaLista.body).toEqual(outraLista.body);
  });

  it('deve devolver lista vazia para o titular do plano Premium', async () => {
    await publicar({});

    const assinante = await registerAndLogin(app, '700004');
    await prisma.user.update({
      where: { email: assinante.user.email },
      data: { premium: true },
    });

    const resposta = await listar(assinante.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios).toEqual([]);
  });

  it('nao deve exibir anuncio desligado', async () => {
    await publicar({ ativo: false });

    const leitor = await registerAndLogin(app, '700005');
    const resposta = await listar(leitor.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios).toEqual([]);
  });

  it('nao deve exibir anuncio fora da vigencia contratada', async () => {
    await publicar({
      anunciante: 'Posto Exemplo',
      vigenciaInicio: new Date(Date.now() + 7 * DIA),
    });
    await publicar({
      anunciante: 'Oficina Modelo',
      vigenciaFim: new Date(Date.now() - DIA),
    });

    const leitor = await registerAndLogin(app, '700006');
    const resposta = await listar(leitor.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios).toEqual([]);
  });

  it('deve exibir anuncio sem prazo definido', async () => {
    await publicar({ vigenciaInicio: null, vigenciaFim: null });

    const leitor = await registerAndLogin(app, '700007');
    const resposta = await listar(leitor.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios).toHaveLength(1);
  });

  it('deve respeitar a ordem definida para o espaco', async () => {
    await publicar({ anunciante: 'Oficina Modelo', ordem: 2 });
    await publicar({ anunciante: 'Posto Exemplo', ordem: 1 });

    const leitor = await registerAndLogin(app, '700008');
    const resposta = await listar(leitor.token, 'HOME_RODAPE').expect(200);

    expect(resposta.body.anuncios.map((a) => a.anunciante)).toEqual([
      'Posto Exemplo',
      'Oficina Modelo',
    ]);
  });

  it('deve recusar espaco de tela que nao existe', async () => {
    const leitor = await registerAndLogin(app, '700009');

    await listar(leitor.token, 'TELA_CHEIA').expect(400);
  });

  it('deve recusar a consulta sem informar o espaco', async () => {
    const leitor = await registerAndLogin(app, '700010');

    await request(app.getHttpServer())
      .get('/anuncios')
      .set('Authorization', `Bearer ${leitor.token}`)
      .expect(400);
  });

  // Caminho publicado que nao serve arquivo vira um retangulo vazio marcado como publicidade.
  it('deve servir a arte de cada anuncio de demonstracao', async () => {
    await seedAnuncios(prisma);

    const caminhos = ANUNCIOS_DE_DEMONSTRACAO.map((anuncio) => anuncio.imagemUrl);

    for (const caminho of caminhos) {
      const arte = await request(app.getHttpServer()).get(caminho).expect(200);
      expect(arte.headers['content-type']).toContain('image/png');
      expect(Number(arte.headers['content-length'])).toBeGreaterThan(0);
    }
  });

  // A travessia vai codificada porque o cliente HTTP normaliza ".." antes de enviar.
  it('nao deve servir arquivo de fora da pasta publica', async () => {
    const resposta = await request(app.getHttpServer()).get('/static/%2e%2e/package.json');

    expect(resposta.status).not.toBe(200);
  });
});

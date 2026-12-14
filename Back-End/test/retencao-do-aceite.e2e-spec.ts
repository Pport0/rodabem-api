import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { expurgarAceitesVencidos } from '../prisma/scripts/expurgar-aceites';
import { publicarTermo } from '../prisma/seeds/termo.seed';
import { clearDatabase, registerAndLogin, semLimiteDeRequisicoes } from './e2e.utils';

describe('Retencao do aceite do termo (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const arquivoDoTermo = resolve(__dirname, '..', 'prisma', 'termos', 'termo-v1.0.txt');

  const excluirConta = async (token: string) => {
    const perfil = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    return request(app.getHttpServer())
      .delete(`/users/${perfil.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  };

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
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  describe('exclusao da conta', () => {
    it('deve conservar o aceite com o titular identificado depois da conta excluida', async () => {
      const { user, token } = await registerAndLogin(app, '910001');
      const antes = await prisma.user.findUnique({ where: { email: user.email } });

      await excluirConta(token);

      const aceites = await prisma.aceiteTermo.findMany();
      expect(aceites).toHaveLength(1);
      expect(aceites[0].userId).toBeNull();
      expect(aceites[0].titularNome).toBe(user.nome);
      expect(aceites[0].titularEmail).toBe(user.email);
      expect(aceites[0].titularCpf).toBe(antes?.cpfEncrypted);
      expect(aceites[0].excluidoEm).toBeInstanceOf(Date);
    });

    it('deve conservar a data e a versao aceitas, que sao a prova do que foi lido', async () => {
      const { token } = await registerAndLogin(app, '910002');
      const aceiteOriginal = await prisma.aceiteTermo.findFirstOrThrow({
        include: { termo: true },
      });

      await excluirConta(token);

      const sobrevivente = await prisma.aceiteTermo.findFirstOrThrow({ include: { termo: true } });
      expect(sobrevivente.aceitoEm).toEqual(aceiteOriginal.aceitoEm);
      expect(sobrevivente.termo.versao).toBe(aceiteOriginal.termo.versao);
    });

    it('deve excluir a conta mesmo com o aceite sobrevivendo ao titular', async () => {
      const { user, token } = await registerAndLogin(app, '910003');

      await excluirConta(token);

      expect(await prisma.user.count({ where: { email: user.email } })).toBe(0);
    });
  });

  describe('expurgo do prazo de guarda', () => {
    const envelhecerAceite = async (anos: number) => {
      const quando = new Date();
      quando.setFullYear(quando.getFullYear() - anos);
      await prisma.aceiteTermo.updateMany({ data: { excluidoEm: quando } });
    };

    it('deve apagar o aceite de conta excluida ha mais de cinco anos', async () => {
      const { token } = await registerAndLogin(app, '910010');
      await excluirConta(token);
      await envelhecerAceite(6);

      const resultado = await expurgarAceitesVencidos(prisma);

      expect(resultado.apagados).toBe(1);
      expect(await prisma.aceiteTermo.count()).toBe(0);
    });

    it('deve conservar o aceite de conta excluida ha menos de cinco anos', async () => {
      const { token } = await registerAndLogin(app, '910011');
      await excluirConta(token);
      await envelhecerAceite(4);

      const resultado = await expurgarAceitesVencidos(prisma);

      expect(resultado.apagados).toBe(0);
      expect(await prisma.aceiteTermo.count()).toBe(1);
    });

    it('deve conservar o aceite de quem continua com a conta ativa', async () => {
      await registerAndLogin(app, '910012');

      const resultado = await expurgarAceitesVencidos(prisma);

      expect(resultado.apagados).toBe(0);
      expect(await prisma.aceiteTermo.count()).toBe(1);
    });

    it('nao deve apagar nada quando pedida apenas a simulacao', async () => {
      const { token } = await registerAndLogin(app, '910013');
      await excluirConta(token);
      await envelhecerAceite(6);

      const resultado = await expurgarAceitesVencidos(prisma, { simular: true });

      expect(resultado.encontrados).toBe(1);
      expect(resultado.apagados).toBe(0);
      expect(await prisma.aceiteTermo.count()).toBe(1);
    });
  });

  describe('publicacao do termo', () => {
    it('deve publicar o texto do arquivo e deixa-lo como unico vigente', async () => {
      await prisma.aceiteTermo.deleteMany();
      await prisma.termoUso.deleteMany();

      await publicarTermo('1.0', prisma);

      const resposta = await request(app.getHttpServer()).get('/termos/vigente').expect(200);
      expect(resposta.body.versao).toBe('1.0');
      expect(resposta.body.conteudo).toBe(readFileSync(arquivoDoTermo, 'utf-8').trim());
      expect(await prisma.termoUso.count({ where: { ativo: true } })).toBe(1);
    });

    it('deve publicar com a data de vigencia do documento, nao com a data da insercao', async () => {
      await prisma.aceiteTermo.deleteMany();
      await prisma.termoUso.deleteMany();

      await publicarTermo('1.0', prisma);

      const resposta = await request(app.getHttpServer()).get('/termos/vigente').expect(200);
      expect(resposta.body.publicadoEm).toContain('2026-10-28');
    });

    it('deve recusar alterar o texto de uma versao ja publicada', async () => {
      await prisma.aceiteTermo.deleteMany();
      await prisma.termoUso.deleteMany();
      await prisma.termoUso.create({
        data: { versao: '1.0', conteudo: 'Texto diferente do arquivo aprovado.', ativo: true },
      });

      await expect(publicarTermo('1.0', prisma)).rejects.toThrow(/7\.1/);

      // Sem isto, a versao "1.0" com texto errado fica no banco e derruba a suite seguinte que
      // roda o seed de verdade, que recusaria publicar por cima dela.
      await prisma.termoUso.deleteMany({ where: { versao: '1.0' } });
    });

    it('deve recusar publicar versao cujo arquivo nao existe', async () => {
      await expect(publicarTermo('99.9', prisma)).rejects.toThrow(/não encontrado/);
    });
  });
});

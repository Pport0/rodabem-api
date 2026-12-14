import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import { TipoCombustivel } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  buildUserPayload,
  buildValidCpf,
  clearDatabase,
  createTruck,
  registerAndLogin,
  semLimiteDeRequisicoes,
} from './e2e.utils';

describe('Usuarios (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const autenticar = async (sufixo: string) => {
    const { user, token } = await registerAndLogin(app, sufixo);
    const perfil = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${token}`);
    return { user, token, id: perfil.body.id as number };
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

  describe('POST /users', () => {
    it('deve cadastrar usuario com dados validos', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send(buildUserPayload('300001'))
        .expect(201);

      expect(resposta.body.id).toBeDefined();
    });

    it('deve recusar cadastro com telefone ja usado por outra conta', async () => {
      const primeiro = buildUserPayload('300040');
      await request(app.getHttpServer()).post('/users').send(primeiro).expect(201);

      const segundo = { ...buildUserPayload('300041'), telefone: primeiro.telefone };

      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send(segundo)
        .expect(409);

      expect(resposta.body.message).toMatch(/telefone/i);
    });

    it('deve permitir cadastro sem telefone, mesmo com outra conta sem telefone', async () => {
      const primeiro = { ...buildUserPayload('300042'), telefone: undefined };
      const segundo = { ...buildUserPayload('300043'), telefone: undefined };

      await request(app.getHttpServer()).post('/users').send(primeiro).expect(201);
      await request(app.getHttpServer()).post('/users').send(segundo).expect(201);
    });

    it('nunca deve devolver senha nem cpf na resposta do cadastro', async () => {
      const payload = buildUserPayload('300002');

      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send(payload)
        .expect(201);

      const corpo = JSON.stringify(resposta.body);
      expect(corpo).not.toContain(payload.senha);
      expect(corpo).not.toContain(payload.cpf);
      expect(resposta.body).not.toHaveProperty('senhaHash');
      expect(resposta.body).not.toHaveProperty('cpfEncrypted');
      expect(resposta.body).not.toHaveProperty('cpfHash');
    });

    it.each([
      ['quantidade de digitos diferente de onze', '123456789012'],
      ['sequencia de digito repetido', '11111111111'],
      ['primeiro digito verificador errado', '52998224735'],
      ['segundo digito verificador errado', '52998224724'],
    ])('deve recusar cpf com %s', async (_, cpf) => {
      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send({ ...buildUserPayload(`3100${cpf.slice(-2)}`), cpf })
        .expect(400);

      expect(resposta.body.message).toBe('CPF inválido.');
    });

    it('deve recusar cpf ja cadastrado', async () => {
      const payload = buildUserPayload('300004');
      await request(app.getHttpServer()).post('/users').send(payload).expect(201);

      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send({ ...payload, email: 'outro@example.com', telefone: '62999000111' })
        .expect(409);

      expect(resposta.body.message).toBe('CPF já cadastrado');
    });

    it('deve recusar email ja cadastrado', async () => {
      const payload = buildUserPayload('300005');
      await request(app.getHttpServer()).post('/users').send(payload).expect(201);

      const resposta = await request(app.getHttpServer())
        .post('/users')
        .send({ ...payload, cpf: buildValidCpf('300006'), telefone: '62999000222' })
        .expect(409);

      expect(resposta.body.message).toBe('E-mail já cadastrado');
    });

    it('deve permitir cadastro sem autenticacao', async () => {
      await request(app.getHttpServer())
        .post('/users')
        .send(buildUserPayload('300007'))
        .expect(201);
    });
  });

  describe('GET /users/me', () => {
    it('deve devolver o perfil do usuario autenticado', async () => {
      const { user, token } = await autenticar('300010');

      const resposta = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(resposta.body).toMatchObject({
        nome: user.nome,
        email: user.email,
        telefone: user.telefone,
      });
    });

    it('deve devolver o cpf decifrado', async () => {
      const { user, token } = await autenticar('300011');

      const resposta = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(resposta.body.cpf).toBe(user.cpf);
    });

    it('nunca deve expor a senha nem o cpf cifrado', async () => {
      const { token } = await autenticar('300012');

      const resposta = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(resposta.body).not.toHaveProperty('senhaHash');
      expect(resposta.body).not.toHaveProperty('cpfEncrypted');
      expect(resposta.body).not.toHaveProperty('cpfHash');
    });

    it('deve exigir autenticacao', async () => {
      await request(app.getHttpServer()).get('/users/me').expect(401);
    });

    it('deve recusar token invalidado por logout', async () => {
      const { token } = await autenticar('300013');

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(201);

      await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    });
  });

  describe('GET /users', () => {
    it('nao deve existir rota de listagem de usuarios', async () => {
      const { token } = await autenticar('300020');
      const outro = await registerAndLogin(app, '300021');

      const resposta = await request(app.getHttpServer())
        .get('/users')
        .query({ page: 1, limit: 50 })
        .set('Authorization', `Bearer ${token}`);

      expect(resposta.status).toBe(404);
      expect(JSON.stringify(resposta.body)).not.toContain(outro.user.email);
    });

  });

  describe('PUT /users/:id', () => {
    it('deve permitir editar o proprio cadastro', async () => {
      const { token, id } = await autenticar('300030');

      const resposta = await request(app.getHttpServer())
        .put(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ nome: 'Nome Alterado' })
        .expect(200);

      expect(resposta.body.nome).toBe('Nome Alterado');
    });

    it('deve impedir editar o cadastro de outro usuario', async () => {
      const primeiro = await autenticar('300031');
      const segundo = await autenticar('300032');

      const resposta = await request(app.getHttpServer())
        .put(`/users/${segundo.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .send({ nome: 'Invadido' })
        .expect(403);

      expect(resposta.body.message).toBe(
        'Você não tem permissão para editar este usuário.',
      );
    });

    it('nao deve alterar os dados do outro usuario ao recusar', async () => {
      const primeiro = await autenticar('300033');
      const segundo = await autenticar('300034');

      await request(app.getHttpServer())
        .put(`/users/${segundo.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .send({ nome: 'Invadido' })
        .expect(403);

      const perfil = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${segundo.token}`)
        .expect(200);

      expect(perfil.body.nome).toBe(segundo.user.nome);
    });

    it('nunca deve devolver campos sensiveis apos a edicao', async () => {
      const { token, id } = await autenticar('300035');

      const resposta = await request(app.getHttpServer())
        .put(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ nome: 'Nome Alterado' })
        .expect(200);

      expect(resposta.body).not.toHaveProperty('senhaHash');
      expect(resposta.body).not.toHaveProperty('cpfEncrypted');
    });

    it('deve exigir autenticacao', async () => {
      await request(app.getHttpServer()).put('/users/1').send({ nome: 'x' }).expect(401);
    });

    it('deve recusar email de outro usuario com 409, e nao 500', async () => {
      const primeiro = await autenticar('300070');
      const segundo = await autenticar('300071');

      const resposta = await request(app.getHttpServer())
        .put(`/users/${primeiro.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .send({ email: segundo.user.email })
        .expect(409);

      expect(resposta.body.message).toBe('E-mail já cadastrado');
    });

    it('deve recusar telefone de outro usuario com 409, e nao 500', async () => {
      const primeiro = await autenticar('300072');
      const segundo = await autenticar('300073');

      const resposta = await request(app.getHttpServer())
        .put(`/users/${primeiro.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .send({ telefone: segundo.user.telefone })
        .expect(409);

      expect(resposta.body.message).toBe('Telefone já cadastrado');
    });

    it('deve aceitar reenviar o proprio email e telefone', async () => {
      const { user, token, id } = await autenticar('300074');

      await request(app.getHttpServer())
        .put(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          nome: 'Nome Alterado',
          email: user.email,
          telefone: user.telefone,
        })
        .expect(200);
    });
  });

  describe('DELETE /users/:id', () => {
    it('deve permitir excluir o proprio cadastro sem vinculos', async () => {
      const { token, id } = await autenticar('300040');

      const resposta = await request(app.getHttpServer())
        .delete(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(resposta.body.message).toBe('Usuário excluído com sucesso!');
    });

    it('deve impedir excluir o cadastro de outro usuario', async () => {
      const primeiro = await autenticar('300041');
      const segundo = await autenticar('300042');

      const resposta = await request(app.getHttpServer())
        .delete(`/users/${segundo.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .expect(403);

      expect(resposta.body.message).toBe(
        'Você não tem permissão para excluir este usuário.',
      );
    });

    it('nao deve excluir o outro usuario ao recusar', async () => {
      const primeiro = await autenticar('300043');
      const segundo = await autenticar('300044');

      await request(app.getHttpServer())
        .delete(`/users/${segundo.id}`)
        .set('Authorization', `Bearer ${primeiro.token}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${segundo.token}`)
        .expect(200);
    });

    it('deve excluir a conta em uma unica chamada, com caminhao e registros vinculados', async () => {
      const { token, id } = await autenticar('300045');
      const caminhao = await createTruck(app, token).expect(201);
      const caminhaoId = caminhao.body.caminhao.id;

      await request(app.getHttpServer())
        .post('/documentos')
        .set('Authorization', `Bearer ${token}`)
        .send({
          nome: 'CNH',
          numero: '123123123',
          dataEmissao: new Date(Date.now() - 365 * 86400000).toISOString(),
          dataVencimento: new Date(Date.now() + 365 * 86400000).toISOString(),
          caminhaoId,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/abastecimentos')
        .set('Authorization', `Bearer ${token}`)
        .send({
          tipoCombustivel: TipoCombustivel.DIESEL_S10,
          precoPorLitro: 6.39,
          totalLitros: 100,
          quilometragem: 180000,
        })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(await prisma.user.count({ where: { id } })).toBe(0);
      expect(await prisma.caminhao.count({ where: { userId: id } })).toBe(0);
      expect(await prisma.documento.count({ where: { userId: id } })).toBe(0);
      expect(await prisma.abastecimento.count({ where: { userId: id } })).toBe(0);
    });

    it('nao deve aceitar o token de uma conta excluida', async () => {
      const { token, id } = await autenticar('300046');
      await createTruck(app, token).expect(201);

      await request(app.getHttpServer())
        .delete(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    });

    it('deve recusar como sessao invalida, e nao como termo pendente, o token da conta excluida', async () => {
      // A conta apagada nao tem aceite de termo porque nao tem dono. Sem esta distincao o
      // aplicativo entende "precisa aceitar o termo" e abre a tela do termo em vez do login.
      const { token, id } = await autenticar('300047');

      await request(app.getHttpServer())
        .delete(`/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const resposta = await request(app.getHttpServer())
        .get('/documentos')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);

      expect(resposta.body.code).toBeUndefined();
    });

    it('deve exigir autenticacao', async () => {
      await request(app.getHttpServer()).delete('/users/1').expect(401);
    });
  });

  describe('PATCH /users/me/senha', () => {
    it('deve alterar a senha com a senha atual correta', async () => {
      const { user, token } = await autenticar('300050');

      const resposta = await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: user.senha, novaSenha: 'novaSenha456' })
        .expect(200);

      expect(resposta.body.message).toBe('Senha alterada com sucesso.');
    });

    it('deve permitir autenticar com a nova senha', async () => {
      const { user, token } = await autenticar('300051');

      await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: user.senha, novaSenha: 'novaSenha456' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ telefone: user.telefone, senha: 'novaSenha456' })
        .expect(201);
    });

    it('deve invalidar a senha anterior', async () => {
      const { user, token } = await autenticar('300052');

      await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: user.senha, novaSenha: 'novaSenha456' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ telefone: user.telefone, senha: user.senha })
        .expect(401);
    });

    it('deve recusar senha atual incorreta', async () => {
      const { token } = await autenticar('300053');

      const resposta = await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: 'senha-errada', novaSenha: 'novaSenha456' })
        .expect(400);

      expect(resposta.body.message).toBe('Senha atual incorreta.');
    });

    it('deve recusar nova senha com menos de seis caracteres', async () => {
      const { user, token } = await autenticar('300054');

      const resposta = await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: user.senha, novaSenha: '12345' })
        .expect(400);

      expect([].concat(resposta.body.message)).toContain(
        'A nova senha deve ter pelo menos 6 caracteres.',
      );
    });

    it('nao deve alterar a senha quando a nova e curta demais', async () => {
      const { user, token } = await autenticar('300055');

      await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${token}`)
        .send({ senhaAtual: user.senha, novaSenha: '12345' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ telefone: user.telefone, senha: user.senha })
        .expect(201);
    });

    it('nao deve alterar a senha de outro usuario', async () => {
      const primeiro = await autenticar('300056');
      const segundo = await autenticar('300057');

      await request(app.getHttpServer())
        .patch('/users/me/senha')
        .set('Authorization', `Bearer ${primeiro.token}`)
        .send({ senhaAtual: primeiro.user.senha, novaSenha: 'novaSenha456' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ telefone: segundo.user.telefone, senha: segundo.user.senha })
        .expect(201);
    });

    it('deve exigir autenticacao', async () => {
      await request(app.getHttpServer())
        .patch('/users/me/senha')
        .send({ senhaAtual: 'x', novaSenha: 'novaSenha456' })
        .expect(401);
    });
  });
});

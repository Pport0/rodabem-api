import { BadRequestException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ScanService } from '../src/caminhao/scan/scan.service';
import { ScanDocumentoService } from '../src/documento/scan/scan-documento.service';
import {
  clearDatabase,
  configurarComoProducao,
  registerAndLogin,
  semLimiteDeRequisicoes,
} from './e2e.utils';

describe('Scan de documentos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;

  const scanCaminhao = { processarDocumento: jest.fn() };
  const scanDocumento = { processarDocumento: jest.fn() };

  const resultadoCaminhao = {
    arquivoUrl: 'https://cdn/crlv.jpg',
    publicId: 'rodabem/crlv',
    dadosExtraidos: { placa: 'ABC1D23', modelo: 'FH 540', renavam: '12345678901' },
    camposObrigatoriosFaltando: [],
    confianca: 'alta',
    mensagem: 'Dados extraídos com sucesso. Revise antes de confirmar o cadastro.',
  };

  const resultadoDocumento = {
    arquivoUrl: 'https://cdn/cnh.jpg',
    publicId: 'rodabem/cnh',
    dadosExtraidos: { nome: 'CNH', numero: '12345678901' },
    camposObrigatoriosFaltando: ['dataEmissao', 'dataVencimento'],
    confianca: 'media',
    mensagem: 'Extração concluída. Preencha manualmente: dataEmissao, dataVencimento.',
  };

  const imagem = () => Buffer.from('conteudo-da-imagem');

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getStorageToken())
      .useValue(semLimiteDeRequisicoes)
      .overrideProvider(ScanService)
      .useValue(scanCaminhao)
      .overrideProvider(ScanDocumentoService)
      .useValue(scanDocumento)
      .compile();

    app = moduleFixture.createNestApplication();
    configurarComoProducao(app);
    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    scanCaminhao.processarDocumento.mockResolvedValue(resultadoCaminhao);
    scanDocumento.processarDocumento.mockResolvedValue(resultadoDocumento);
    await clearDatabase(prisma);
    ({ token } = await registerAndLogin(app, '200001'));
  });

  afterAll(async () => {
    await clearDatabase(prisma);
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /caminhao/scan', () => {
    it('deve extrair os dados do arquivo enviado', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'crlv.jpg')
        .expect(201);

      expect(resposta.body).toEqual(resultadoCaminhao);
    });

    it('deve recusar requisicao sem arquivo', async () => {
      await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });

    it('deve informar que nenhum arquivo foi enviado', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`);

      expect(resposta.body.message).toBe('Nenhum arquivo enviado.');
    });

    it('deve recusar arquivo enviado em campo diferente de documento', async () => {
      await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('arquivo', imagem(), 'crlv.jpg')
        .expect(400);
    });

    it('deve repassar o nome e o tipo originais ao servico', async () => {
      await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'crlv.jpg')
        .expect(201);

      expect(scanCaminhao.processarDocumento).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({
          originalname: 'crlv.jpg',
          mimetype: 'image/jpeg',
        }),
      );
    });

    it('deve devolver 400 quando o servico recusa o formato', async () => {
      scanCaminhao.processarDocumento.mockRejectedValue(
        new BadRequestException(
          'Envie o documento em um formato compatível. Formatos aceitos: PDF, JPG, JPEG, PNG.',
        ),
      );

      const resposta = await request(app.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'planilha.xls')
        .expect(400);

      expect(resposta.body.message).toContain('Formatos aceitos');
    });

    it('deve exigir autenticacao, como o scan de documento', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/caminhao/scan')
        .attach('documento', imagem(), 'crlv.jpg');

      expect(resposta.status).toBe(401);
    });

    it('nao deve processar arquivo de solicitante anonimo', async () => {
      await request(app.getHttpServer())
        .post('/caminhao/scan')
        .attach('documento', imagem(), 'crlv.jpg');

      expect(scanCaminhao.processarDocumento).not.toHaveBeenCalled();
    });
  });

  describe('POST /documentos/scan', () => {
    it('deve extrair os dados do arquivo enviado', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(201);

      expect(resposta.body).toEqual(resultadoDocumento);
    });

    it('deve recusar requisicao sem autenticacao', async () => {
      await request(app.getHttpServer())
        .post('/documentos/scan')
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(401);
    });

    it('nao deve acionar o servico quando falta autenticacao', async () => {
      await request(app.getHttpServer())
        .post('/documentos/scan')
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(401);

      expect(scanDocumento.processarDocumento).not.toHaveBeenCalled();
    });


    it('deve recusar arquivo enviado em campo diferente de documento', async () => {
      await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('anexo', imagem(), 'cnh.jpg')
        .expect(400);
    });

    it('deve aceitar PDF', async () => {
      await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'cnh.pdf')
        .expect(201);

      expect(scanDocumento.processarDocumento).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ mimetype: 'application/pdf' }),
      );
    });

    it('deve devolver os campos obrigatorios que faltaram', async () => {
      const resposta = await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(201);

      expect(resposta.body.camposObrigatoriosFaltando).toEqual([
        'dataEmissao',
        'dataVencimento',
      ]);
    });

    it('deve devolver 400 quando o servico recusa o formato', async () => {
      scanDocumento.processarDocumento.mockRejectedValue(
        new BadRequestException(
          'Envie o documento em um formato compatível. Formatos aceitos: PDF, JPG, JPEG, PNG.',
        ),
      );

      await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'arquivo.txt')
        .expect(400);
    });

    it('deve devolver 400 quando o upload do arquivo falha', async () => {
      scanDocumento.processarDocumento.mockRejectedValue(
        new BadRequestException('Erro ao fazer upload do arquivo.'),
      );

      const resposta = await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(400);

      expect(resposta.body.message).toBe('Erro ao fazer upload do arquivo.');
    });

    it('deve recusar token invalidado por logout', async () => {
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(201);

      await request(app.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${token}`)
        .attach('documento', imagem(), 'cnh.jpg')
        .expect(401);
    });
  });

  describe('envios recusados, contra o servico real', () => {
    let appReal: INestApplication;

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(getStorageToken())
        .useValue(semLimiteDeRequisicoes)
        .compile();

      appReal = moduleFixture.createNestApplication();
      configurarComoProducao(appReal);
      await appReal.init();
      await appReal.listen(0);

    });

    afterAll(async () => {
      await appReal.close();
    });

    it('deve recusar requisicao sem arquivo no scan de documento', async () => {
      const { token: tokenReal } = await registerAndLogin(appReal, '930001');

      const resposta = await request(appReal.getHttpServer())
        .post('/documentos/scan')
        .set('Authorization', `Bearer ${tokenReal}`)
        .expect(400);

      expect(resposta.body.message).toBe('Nenhum arquivo enviado.');
    });

    // O multer corta o envio no meio quando passa do limite, e quem traduz a recusa para a
    // mensagem que o usuario le e o ArquivoGrandeFilter, registrado no bootstrap. Dublar o service
    // para rejeitar nao exercita nem o corte nem a traducao.
    it('deve recusar arquivo acima do limite de tamanho', async () => {
      const { token: tokenReal } = await registerAndLogin(appReal, '930003');

      const resposta = await request(appReal.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${tokenReal}`)
        .attach('documento', Buffer.alloc(13 * 1024 * 1024, 1), 'crlv.jpg');

      expect(resposta.status).toBe(400);
      expect(resposta.body.message).toContain('Arquivo muito grande');
      expect(resposta.body.message).toContain('12MB');
    });

    // Corpo JSON grande demais e barrado pelo body-parser, antes do filtro, entao este cenario
    // nao exercita o ArquivoGrandeFilter — o ramo dele esta coberto no unitario. O que se afirma
    // aqui e a resposta ao usuario: falar em "arquivo" para quem nao mandou arquivo nenhum manda
    // a pessoa procurar um problema que ela nao tem.
    it('nao deve falar em arquivo quando o corpo grande demais e JSON', async () => {
      const resposta = await request(appReal.getHttpServer())
        .post('/users')
        .set('Content-Type', 'application/json')
        .send({ nome: 'x'.repeat(300_000), email: 'a@b.com', senha: '123456', cpf: '1' });

      expect(resposta.status).toBe(413);
      expect(JSON.stringify(resposta.body)).not.toContain('Arquivo muito grande');
    });

    it('deve recusar requisicao sem arquivo no scan de caminhao', async () => {
      const { token: tokenReal } = await registerAndLogin(appReal, '930002');

      const resposta = await request(appReal.getHttpServer())
        .post('/caminhao/scan')
        .set('Authorization', `Bearer ${tokenReal}`)
        .expect(400);

      expect(resposta.body.message).toBe('Nenhum arquivo enviado.');
    });
  });

});

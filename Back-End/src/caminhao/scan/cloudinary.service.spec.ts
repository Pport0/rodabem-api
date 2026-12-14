import { BadRequestException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryService } from './cloudinary.service';

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn(),
    },
    utils: {
      private_download_url: jest.fn(() => 'https://cdn/assinada'),
    },
  },
}));

describe('CloudinaryService', () => {
  let service: CloudinaryService;
  let silenciarErro: jest.SpyInstance;

  const configService = {
    get: jest.fn((chave: string) => `valor-${chave}`),
  };

  const prisma = {
    arquivoEnviado: { create: jest.fn(), deleteMany: jest.fn() },
  };

  const buffer = Buffer.from('conteudo-do-arquivo');

  const responderUpload = (erro: unknown, resultado: unknown) => {
    jest
      .mocked(cloudinary.uploader.upload_stream)
      .mockImplementation(((_opcoes: any, callback: any) => {
        return { end: jest.fn(() => callback(erro, resultado)) };
      }) as any);
  };

  const opcoesDoUpload = () =>
    jest.mocked(cloudinary.uploader.upload_stream).mock.calls[0][0] as any;

  beforeAll(() => {
    silenciarErro = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterAll(() => silenciarErro.mockRestore());

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CloudinaryService(configService as any, prisma as any);
  });

  describe('configuracao', () => {
    it('deve configurar o cloudinary com as credenciais do ConfigService', () => {
      expect(cloudinary.config).toHaveBeenCalledWith({
        cloud_name: 'valor-CLOUDINARY_CLOUD_NAME',
        api_key: 'valor-CLOUDINARY_API_KEY',
        api_secret: 'valor-CLOUDINARY_API_SECRET',
      });
    });

  });

  describe('uploadFile', () => {
    it('deve devolver apenas o identificador, nunca uma url publica do arquivo', async () => {
      responderUpload(null, {
        secure_url: 'https://cdn/arquivo.jpg',
        public_id: 'rodabem/arquivo',
      });

      await expect(service
        .uploadFile(buffer, 'documento.jpg', 7)).resolves.toEqual({
        publicId: 'rodabem/arquivo',
      });
    });

    it('deve enviar o arquivo como restrito, e nao como publico', async () => {
      responderUpload(null, { secure_url: 'u', public_id: 'p' });

      await service
        .uploadFile(buffer, 'documento.jpg', 7);

      expect(opcoesDoUpload().type).toBe('authenticated');
    });

    it('deve enviar o buffer recebido para o stream de upload', async () => {
      const end = jest.fn((cb?: unknown) => cb);
      jest
        .mocked(cloudinary.uploader.upload_stream)
        .mockImplementation(((_opcoes: any, callback: any) => ({
          end: jest.fn((dados: Buffer) => {
            end(dados);
            callback(null, { secure_url: 'u', public_id: 'p' });
          }),
        })) as any);

      await service
        .uploadFile(buffer, 'documento.jpg', 7);

      expect(end).toHaveBeenCalledWith(buffer);
    });





    it('deve registrar quem enviou o arquivo', async () => {
      responderUpload(null, { secure_url: 'u', public_id: 'rodabem/enviado' });

      await service.uploadFile(buffer, 'documento.jpg', 7);

      expect(prisma.arquivoEnviado.create).toHaveBeenCalledWith({
        data: { publicId: 'rodabem/enviado', userId: 7 },
      });
    });

    it('nao deve deixar arquivo sem dono quando o registro falha', async () => {
      responderUpload(null, { secure_url: 'u', public_id: 'rodabem/enviado' });
      prisma.arquivoEnviado.create.mockRejectedValueOnce(new Error('banco fora'));

      await expect(service.uploadFile(buffer, 'documento.jpg', 7)).rejects.toThrow(
        'banco fora',
      );

      expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
        'rodabem/enviado',
        expect.objectContaining({ type: 'authenticated' }),
      );
    });

    it('nao deve levar o nome do arquivo do usuario para o caminho guardado', async () => {
      responderUpload(null, { secure_url: 'u', public_id: 'p' });

      await service.uploadFile(buffer, 'cnh-joao-silva.jpg', 7);

      expect(opcoesDoUpload().public_id).not.toContain('cnh-joao-silva');
    });

    it('deve definir um timeout para o envio', async () => {
      responderUpload(null, { secure_url: 'u', public_id: 'p' });

      await service
        .uploadFile(buffer, 'documento.jpg', 7);

      expect(opcoesDoUpload().timeout).toBe(120000);
    });

    it('deve rejeitar quando o cloudinary retorna erro', async () => {
      responderUpload(new Error('falha de rede'), null);

      await expect(service
        .uploadFile(buffer, 'documento.jpg', 7)).rejects.toThrow(
        'falha de rede',
      );
    });

    it('deve rejeitar quando nao ha erro mas tambem nao ha resultado', async () => {
      responderUpload(null, null);

      await expect(service
        .uploadFile(buffer, 'documento.jpg', 7)).rejects.toThrow(
        'Upload sem resultado',
      );
    });

    it('nao deve resolver silenciosamente quando o envio falha', async () => {
      responderUpload(new Error('Invalid api_key'), null);

      const resultado = await service
        .uploadFile(buffer, 'documento.jpg', 7)
        .then(() => 'resolveu')
        .catch(() => 'rejeitou');

      expect(resultado).toBe('rejeitou');
    });


  });

  describe('getSignedUrl', () => {
    it('deve gerar url assinada e temporaria para o arquivo restrito', async () => {
      const agora = 1800000000;
      jest.spyOn(Date, 'now').mockReturnValue(agora * 1000);

      await service.getSignedUrl('rodabem/arquivo', 300);

      expect(cloudinary.utils.private_download_url).toHaveBeenCalledWith(
        'rodabem/arquivo',
        '',
        expect.objectContaining({ type: 'authenticated', expires_at: agora + 300 }),
      );
      jest.spyOn(Date, 'now').mockRestore();
    });

    it('deve usar validade padrao quando nenhuma e informada', async () => {
      const agora = 1800000000;
      jest.spyOn(Date, 'now').mockReturnValue(agora * 1000);

      await service.getSignedUrl('rodabem/arquivo');

      expect(cloudinary.utils.private_download_url).toHaveBeenCalledWith(
        'rodabem/arquivo',
        '',
        expect.objectContaining({ expires_at: agora + 300 }),
      );
      jest.spyOn(Date, 'now').mockRestore();
    });
  });

  describe('deleteFile', () => {
    it('deve remover o arquivo pelo identificador publico', async () => {
      jest.mocked(cloudinary.uploader.destroy).mockResolvedValue({} as any);

      await service.deleteFile('rodabem/arquivo');

      expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
        'rodabem/arquivo',
        expect.objectContaining({ type: 'authenticated' }),
      );
    });

    it('deve propagar falha ao remover o arquivo', async () => {
      jest
        .mocked(cloudinary.uploader.destroy)
        .mockRejectedValue(new Error('nao encontrado'));

      await expect(service.deleteFile('rodabem/arquivo')).rejects.toThrow(
        'nao encontrado',
      );
    });
  });
});

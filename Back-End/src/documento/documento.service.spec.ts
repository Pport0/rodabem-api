import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { DocumentoService } from './documento.service';

describe('DocumentoService', () => {
  let service: DocumentoService;

  const prisma = {
    user: {
      findUnique: jest.fn(async () => ({ diasAlertaVencimento: 30 })),
    },
    caminhao: {
      findUnique: jest.fn(),
    },
    arquivoEnviado: {
      findUnique: jest.fn(async () => null),
    },
    documento: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  const configService = {
    get: jest.fn().mockReturnValue(30),
  };

  const cloudinaryService = {
    uploadFile: jest.fn(),
    deleteFile: jest.fn(),
  };

  const userId = 1;
  const now = new Date();

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DocumentoService(prisma as any, cloudinaryService as any);
  });

  it('deve cadastrar documento com dados validos', async () => {
    prisma.caminhao.findUnique.mockResolvedValue({ id: 10, userId });
    prisma.documento.create.mockResolvedValue({ id: 1, userId });

    const result = await service.create(userId, {
      nome: 'CRLV',
      numero: 'DOC-001',
      dataEmissao: '2026-01-01',
      dataVencimento: '2026-12-31',
      caminhaoId: 10,
    });

    expect(prisma.documento.create).toHaveBeenCalled();
    expect(result.message).toBe('Documento cadastrado com sucesso');
  });

  it('deve cadastrar documento de motorista sem caminhao', async () => {
    prisma.documento.create.mockResolvedValue({ id: 2, userId, caminhaoId: null });

    const result = await service.create(userId, {
      nome: 'CNH',
      numero: 'MOT-001',
      dataEmissao: '2026-01-01',
      dataVencimento: '2026-12-31',
    });

    expect(prisma.caminhao.findUnique).not.toHaveBeenCalled();
    expect(prisma.documento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        nome: 'CNH',
        numero: 'MOT-001',
        caminhaoId: null,
        userId,
      }),
    });
    expect(result.message).toBe('Documento cadastrado com sucesso');
  });

  it('deve impedir cadastro com data de vencimento anterior a emissao', async () => {
    await expect(
      service.create(userId, {
        nome: 'CRLV',
        numero: 'DOC-001',
        dataEmissao: '2026-12-31',
        dataVencimento: '2026-01-01',
        caminhaoId: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve calcular status como valido, vencendo e expirado', async () => {
    prisma.documento.findMany.mockResolvedValue([
      {
        id: 1,
        userId,
        caminhaoId: 10,
        dataVencimento: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
      },
      {
        id: 2,
        userId,
        caminhaoId: null,
        dataVencimento: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      },
      {
        id: 3,
        userId,
        caminhaoId: 11,
        dataVencimento: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    ]);

    const result = await service.findAll(userId);

    expect(result[0].status).toBe('VALIDO');
    expect(result[0].vinculo).toBe('CAMINHAO');
    expect(result[1].status).toBe('VENCENDO');
    expect(result[1].vinculo).toBe('MOTORISTA');
    expect(result[2].status).toBe('EXPIRADO');
  });

  it('deve listar apenas documentos do proprio usuario', async () => {
    prisma.documento.findMany.mockResolvedValue([]);

    await service.findAll(userId);

    expect(prisma.documento.findMany).toHaveBeenCalledWith({
      where: { userId },
    });
  });

  it('deve recusar cadastro que aponta para arquivo enviado por outro usuario', async () => {
    prisma.arquivoEnviado.findUnique.mockResolvedValue({
      publicId: 'rodabem/arquivo-alheio',
      userId: 99,
    });

    await expect(
      service.create(userId, {
        nome: 'CNH',
        numero: 'MOT-002',
        dataEmissao: '2026-01-01',
        dataVencimento: '2026-12-31',
        publicId: 'rodabem/arquivo-alheio',
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.documento.create).not.toHaveBeenCalled();
  });

  it('deve recusar cadastro com arquivo que ninguem enviou', async () => {
    prisma.arquivoEnviado.findUnique.mockResolvedValue(null);

    await expect(
      service.create(userId, {
        nome: 'CNH',
        numero: 'MOT-003',
        dataEmissao: '2026-01-01',
        dataVencimento: '2026-12-31',
        publicId: 'rodabem/chutado',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('deve aceitar cadastro com arquivo enviado pelo proprio usuario', async () => {
    prisma.arquivoEnviado.findUnique.mockResolvedValue({
      publicId: 'rodabem/meu-arquivo',
      userId,
    });
    prisma.documento.create.mockResolvedValue({ id: 5, userId });

    const result = await service.create(userId, {
      nome: 'CNH',
      numero: 'MOT-004',
      dataEmissao: '2026-01-01',
      dataVencimento: '2026-12-31',
      publicId: 'rodabem/meu-arquivo',
    });

    expect(result.message).toBe('Documento cadastrado com sucesso');
  });

  it('deve recusar troca do arquivo por um enviado por outro usuario', async () => {
    prisma.documento.findUnique.mockResolvedValue({
      id: 9,
      userId,
      publicId: 'rodabem/meu-arquivo',
      dataEmissao: new Date('2026-01-01'),
      dataVencimento: new Date('2026-12-31'),
    });
    prisma.arquivoEnviado.findUnique.mockResolvedValue({
      publicId: 'rodabem/arquivo-alheio',
      userId: 99,
    });

    await expect(
      service.update(userId, 9, { publicId: 'rodabem/arquivo-alheio' }),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.documento.update).not.toHaveBeenCalled();
  });

  it('deve apagar do armazenamento o arquivo substituido na edicao', async () => {
    prisma.documento.findUnique.mockResolvedValue({
      id: 9,
      userId,
      publicId: 'rodabem/arquivo-antigo',
      dataEmissao: new Date('2026-01-01'),
      dataVencimento: new Date('2026-12-31'),
    });
    prisma.arquivoEnviado.findUnique.mockResolvedValue({
      publicId: 'rodabem/arquivo-novo',
      userId,
    });
    prisma.documento.update.mockResolvedValue({ id: 9, userId });

    await service.update(userId, 9, { publicId: 'rodabem/arquivo-novo' });

    expect(cloudinaryService.deleteFile).toHaveBeenCalledWith('rodabem/arquivo-antigo');
  });

  it('deve recusar a edicao de documento inexistente', async () => {
    prisma.documento.findUnique.mockResolvedValue(null);

    await expect(
      service.update(userId, 999, { observacao: 'Atualizado' }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.documento.update).not.toHaveBeenCalled();
  });

  it('deve recusar a edicao com vencimento anterior a emissao', async () => {
    prisma.documento.findUnique.mockResolvedValue({ id: 9, userId });

    await expect(
      service.update(userId, 9, {
        dataEmissao: '2026-06-01',
        dataVencimento: '2026-05-01',
      } as never),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.documento.update).not.toHaveBeenCalled();
  });

  it('deve impedir consulta indireta de documento de outro usuario na edicao', async () => {
    prisma.documento.findUnique.mockResolvedValue({ id: 9, userId: 2 });

    await expect(
      service.update(userId, 9, { observacao: 'Atualizado' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('deve permitir edicao do proprio documento', async () => {
    prisma.documento.findUnique.mockResolvedValue({ id: 9, userId });
    prisma.documento.update.mockResolvedValue({ id: 9, observacao: 'Atualizado' });

    const result = await service.update(userId, 9, {
      observacao: 'Atualizado',
    });

    expect(prisma.documento.update).toHaveBeenCalledWith({
      where: { id: 9 },
      data: {
        observacao: 'Atualizado',
        dataEmissao: undefined,
        dataVencimento: undefined,
      },
    });
    expect(result).toEqual({
      id: 9,
      observacao: 'Atualizado',
      possuiArquivo: false,
    });
  });

  it('deve impedir exclusao de documento inexistente', async () => {
    prisma.documento.findUnique.mockResolvedValue(null);

    await expect(service.remove(userId, 123)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('deve remover documento corretamente', async () => {
    prisma.documento.findUnique.mockResolvedValue({ id: 5, userId });
    prisma.documento.delete.mockResolvedValue({ id: 5 });

    const result = await service.remove(userId, 5);

    expect(prisma.documento.delete).toHaveBeenCalledWith({
      where: { id: 5 },
    });
    expect(result).toEqual({ message: 'Documento removido com sucesso' });
  });

  describe('exclusao do arquivo junto com o registro', () => {
    it('deve apagar o arquivo armazenado ao excluir o documento', async () => {
      prisma.documento.findUnique.mockResolvedValue({
        id: 5,
        userId,
        publicId: 'rodabem/crlv-abc123',
      });
      prisma.documento.delete.mockResolvedValue({ id: 5 });

      await service.remove(userId, 5);

      expect(cloudinaryService.deleteFile).toHaveBeenCalledWith('rodabem/crlv-abc123');
    });

    it('nao deve tentar apagar arquivo de documento que nao tem nenhum', async () => {
      prisma.documento.findUnique.mockResolvedValue({ id: 6, userId, publicId: null });
      prisma.documento.delete.mockResolvedValue({ id: 6 });

      await service.remove(userId, 6);

      expect(cloudinaryService.deleteFile).not.toHaveBeenCalled();
    });

    it('deve remover o registro mesmo quando o armazenamento falha', async () => {
      prisma.documento.findUnique.mockResolvedValue({
        id: 7,
        userId,
        publicId: 'rodabem/orfao',
      });
      cloudinaryService.deleteFile.mockRejectedValue(new Error('cdn fora do ar'));
      prisma.documento.delete.mockResolvedValue({ id: 7 });

      await expect(service.remove(userId, 7)).resolves.toEqual({
        message: 'Documento removido com sucesso',
      });
      expect(prisma.documento.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    });

    it('nao deve apagar o arquivo de documento de outro usuario', async () => {
      prisma.documento.findUnique.mockResolvedValue({
        id: 8,
        userId: 99,
        publicId: 'rodabem/de-outro',
      });

      await expect(service.remove(userId, 8)).rejects.toThrow();

      expect(cloudinaryService.deleteFile).not.toHaveBeenCalled();
      expect(prisma.documento.delete).not.toHaveBeenCalled();
    });
  });
});

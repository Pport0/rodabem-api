import { Test } from '@nestjs/testing';
import { DocumentoService } from './documento.service';
import { CloudinaryService } from '../caminhao/scan/cloudinary.service';
import { PrismaService } from '../prisma/prisma.service';

describe('DocumentoService — status pelo vencimento', () => {
  const AGORA = new Date('2026-06-15T12:00:00.000Z');
  const DIA = 24 * 60 * 60 * 1000;

  const montar = async (diasAlerta?: number) => {
    const documentos: { dataVencimento: Date }[] = [];

    const modulo = await Test.createTestingModule({
      providers: [
        DocumentoService,
        {
          provide: PrismaService,
          useValue: {
            documento: { findMany: jest.fn(async () => documentos) },
            user: {
              findUnique: jest.fn(async () =>
                diasAlerta === undefined ? null : { diasAlertaVencimento: diasAlerta },
              ),
            },
          },
        },
        {
          provide: CloudinaryService,
          useValue: { uploadFile: jest.fn(), deleteFile: jest.fn() },
        },
      ],
    }).compile();

    const service = modulo.get(DocumentoService);

    return async (vencimento: Date) => {
      documentos.splice(0, documentos.length, {
        dataVencimento: vencimento,
      });
      const [doc] = await service.findAll(1);
      return doc.status as string;
    };
  };

  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(AGORA);
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  describe('com a janela padrao de 30 dias', () => {
    it.each([
      ['um ano a frente', 365 * DIA, 'VALIDO'],
      ['um dia depois do fim da janela', 31 * DIA, 'VALIDO'],
      ['exatamente no fim da janela', 30 * DIA, 'VENCENDO'],
      ['dentro da janela', 10 * DIA, 'VENCENDO'],
      ['hoje, no comeco do dia', 0, 'VENCENDO'],
      ['hoje, perto do fim do dia', 23 * 60 * 60 * 1000, 'VENCENDO'],
      ['ontem', -1 * DIA, 'EXPIRADO'],
      ['dez dias atras', -10 * DIA, 'EXPIRADO'],
    ])('vencimento %s deve ser %s', async (_nome, deslocamento, esperado) => {
      const statusDe = await montar();

      await expect(
        statusDe(new Date(AGORA.getTime() + (deslocamento as number))),
      ).resolves.toBe(esperado);
    });
  });

  describe('com a janela configurada em outro valor', () => {
    it.each([
      [7, 10 * DIA, 'VALIDO'],
      [7, 7 * DIA, 'VENCENDO'],
      [60, 45 * DIA, 'VENCENDO'],
      [60, 61 * DIA, 'VALIDO'],
    ])(
      'com janela de %s dias, vencimento em %s ms deve ser %s',
      async (janela, deslocamento, esperado) => {
        const statusDe = await montar(janela as number);

        await expect(
          statusDe(new Date(AGORA.getTime() + (deslocamento as number))),
        ).resolves.toBe(esperado);
      },
    );
  });
});

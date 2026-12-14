import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService } from '../caminhao/scan/cloudinary.service';
import { CreateDocumentoDto } from './dto/create-documento.dto';
import { UpdateDocumentoDto } from './dto/update-documento.dto';

@Injectable()
export class DocumentoService {
  private readonly logger = new Logger(DocumentoService.name);

  constructor(
    private prisma: PrismaService,
    private cloudinaryService: CloudinaryService,
  ) {}

  async create(userId: number, data: CreateDocumentoDto) {
    const {
      nome,
      numero,
      dataEmissao,
      dataVencimento,
      caminhaoId,
      observacao,
      arquivoUrl,
      publicId,
    } = data;

    if (!nome || !numero || !dataEmissao || !dataVencimento) {
      throw new BadRequestException('Campos obrigatórios ausentes');
    }

    if (new Date(dataVencimento) < new Date(dataEmissao)) {
      throw new BadRequestException('Data de vencimento inválida');
    }

    await this.exigirArquivoProprio(userId, publicId);

    if (caminhaoId) {
      const caminhao = await this.prisma.caminhao.findUnique({
        where: { id: caminhaoId },
      });
      if (!caminhao || caminhao.userId !== userId) {
        throw new ForbiddenException(
          'Voce nao pode vincular documento a este caminhao.',
        );
      }
    }

    const documento = await this.prisma.documento.create({
      data: {
        nome,
        numero,
        dataEmissao: new Date(dataEmissao),
        dataVencimento: new Date(dataVencimento),
        observacao,
        arquivoUrl: arquivoUrl ?? null,
        publicId: publicId ?? null,
        caminhaoId: caminhaoId ?? null,
        userId,
      },
    });

    return {
      message: 'Documento cadastrado com sucesso',
      documento: this.formatDocumento(documento),
    };
  }

  async findAll(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { diasAlertaVencimento: true },
    });
    const diasAlerta = user?.diasAlertaVencimento ?? 30;

    const documentos = await this.prisma.documento.findMany({
      where: { userId },
    });

    return documentos.map((doc) => ({
      ...this.formatDocumento(doc),
      vinculo: doc.caminhaoId ? 'CAMINHAO' : 'MOTORISTA',
      status: this.getStatus(doc.dataVencimento, diasAlerta),
      diasRestantes: this.getDiasRestantes(doc.dataVencimento),
    }));
  }

  async findOne(userId: number, id: number) {
    const doc = await this.prisma.documento.findUnique({ where: { id } });

    if (!doc) throw new NotFoundException('Documento não encontrado');
    if (doc.userId !== userId) throw new ForbiddenException('Acesso não permitido');

    return {
      ...this.formatDocumento(doc),
      vinculo: doc.caminhaoId ? 'CAMINHAO' : 'MOTORISTA',
      diasRestantes: this.getDiasRestantes(doc.dataVencimento),
    };
  }

  async getArquivoUrl(userId: number, id: number): Promise<string> {
    const doc = await this.prisma.documento.findUnique({ where: { id } });

    if (!doc) {
      throw new NotFoundException('Documento não encontrado');
    }
    if (doc.userId !== userId) {
      throw new ForbiddenException('Acesso não permitido');
    }
    if (!doc.publicId) {
      throw new NotFoundException('Este documento não possui arquivo anexado');
    }

    return this.cloudinaryService.getSignedUrl(doc.publicId, 300);
  }


  // O publicId chega pelo corpo da requisicao. Sem conferir quem o enviou, bastaria apontar para
  // o arquivo de outra pessoa: a rota do arquivo so pergunta se o documento e seu, e seria.
  private async exigirArquivoProprio(userId: number, publicId?: string | null) {
    if (!publicId) return;

    const enviado = await this.prisma.arquivoEnviado.findUnique({
      where: { publicId },
    });

    if (!enviado || enviado.userId !== userId) {
      throw new ForbiddenException('Arquivo não pertence a este usuário.');
    }
  }

  async update(userId: number, id: number, data: UpdateDocumentoDto) {
    const doc = await this.prisma.documento.findUnique({ where: { id } });

    if (!doc) throw new BadRequestException('Documento não encontrado');
    if (doc.userId !== userId) throw new ForbiddenException('Acesso não permitido');

    if (data.caminhaoId) {
      const caminhao = await this.prisma.caminhao.findUnique({
        where: { id: data.caminhaoId },
      });
      if (!caminhao || caminhao.userId !== userId) {
        throw new ForbiddenException(
          'Voce nao pode vincular documento a este caminhao.',
        );
      }
    }

    await this.exigirArquivoProprio(userId, data.publicId);

    const emissaoFinal = data.dataEmissao
      ? new Date(data.dataEmissao)
      : doc.dataEmissao;
    const vencimentoFinal = data.dataVencimento
      ? new Date(data.dataVencimento)
      : doc.dataVencimento;

    if (vencimentoFinal < emissaoFinal) {
      throw new BadRequestException('Data inválida');
    }

    const updated = await this.prisma.documento.update({
      where: { id },
      data: {
        ...data,
        arquivoUrl: undefined,
        dataEmissao: data.dataEmissao ? new Date(data.dataEmissao) : undefined,
        dataVencimento: data.dataVencimento
          ? new Date(data.dataVencimento)
          : undefined,
      },
    });

    // Arquivo substituido nao pode continuar no Cloudinary: ninguem mais aponta para ele,
    // e ele seguiria acessivel por URL assinada para quem tivesse guardado o publicId.
    if (data.publicId && doc.publicId && data.publicId !== doc.publicId) {
      try {
        await this.cloudinaryService.deleteFile(doc.publicId);
      } catch (err: unknown) {
        this.logger.warn(
          'Nao foi possivel remover o arquivo substituido (publicId: ' +
            doc.publicId +
            '): ' +
            (err instanceof Error ? err.message : 'erro desconhecido'),
        );
      }
    }

    return this.formatDocumento(updated);
  }

  async remove(userId: number, id: number) {
    const doc = await this.prisma.documento.findUnique({ where: { id } });

    if (!doc) throw new BadRequestException('Documento não encontrado');
    if (doc.userId !== userId) throw new ForbiddenException('Acesso não permitido');

    if (doc.publicId) {
      try {
        await this.cloudinaryService.deleteFile(doc.publicId);
      } catch (err: unknown) {
        this.logger.warn(
          'Nao foi possivel remover arquivo do Cloudinary (publicId: ' +
            doc.publicId +
            '): ' +
            (err instanceof Error ? err.message : 'erro desconhecido'),
        );
      }
    }

    await this.prisma.documento.delete({ where: { id } });

    return { message: 'Documento removido com sucesso' };
  }

  async alertasVencimento(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { diasAlertaVencimento: true },
    });
    const diasAlerta = user?.diasAlertaVencimento ?? 30;

    const hoje = new Date(this.inicioDoDia(new Date()));
    const limite = new Date(
      hoje.getTime() + diasAlerta * 24 * 60 * 60 * 1000 + (24 * 60 * 60 * 1000 - 1),
    );

    const documentos = await this.prisma.documento.findMany({
      where: {
        userId,
        dataVencimento: { lte: limite, gte: hoje },
      },
      orderBy: { dataVencimento: 'asc' },
      select: {
        id: true,
        nome: true,
        numero: true,
        dataVencimento: true,
        caminhaoId: true,
        publicId: true,
      },
    });

    if (documentos.length === 0) {
      return { alertas: [], mensagem: 'Nenhum documento a vencer.' };
    }

    return {
      alertas: documentos.map((doc) => ({
        id: doc.id,
        nome: doc.nome,
        numero: doc.numero,
        dataVencimento: doc.dataVencimento,
        caminhaoId: doc.caminhaoId,
        vinculo: doc.caminhaoId ? 'CAMINHAO' : 'MOTORISTA',
        diasRestantes: this.getDiasRestantes(doc.dataVencimento),
        possuiArquivo: !!doc.publicId,
      })),
      mensagem: `${documentos.length} documento(s) vencendo nos próximos ${diasAlerta} dias.`,
    };
  }

  private formatDocumento(doc: {
    id: number;
    nome: string;
    numero: string;
    dataEmissao: Date;
    dataVencimento: Date;
    observacao?: string | null;
    arquivoUrl?: string | null;
    publicId?: string | null;
    caminhaoId?: number | null;
    userId: number;
    createdAt?: Date;
    updatedAt?: Date;
  }) {
    const { arquivoUrl: _, ...rest } = doc;
    return { ...rest, possuiArquivo: !!doc.publicId };
  }

  private inicioDoDia(data: Date | string) {
    const d = new Date(data);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  private getStatus(dataVencimento: Date, diasAlerta: number) {
    const diff =
      (this.inicioDoDia(dataVencimento) - this.inicioDoDia(new Date())) /
      (1000 * 60 * 60 * 24);
    if (diff < 0) return 'EXPIRADO';
    if (diff <= diasAlerta) return 'VENCENDO';
    return 'VALIDO';
  }

  private getDiasRestantes(dataVencimento: Date) {
    return Math.round(
      (this.inicioDoDia(dataVencimento) - this.inicioDoDia(new Date())) /
        (1000 * 60 * 60 * 24),
    );
  }
}
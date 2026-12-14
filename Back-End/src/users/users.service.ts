import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { createHash } from '../common/utils/crypto.util';
import { isValidCPF } from './validators/cpf.validator';
import { CryptoService } from '../crypto/crypto.service';
import { CloudinaryService } from '../caminhao/scan/cloudinary.service';
import { TermosService } from '../termos/termos.service';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private prisma: PrismaService,
    private cryptoService: CryptoService,
    private termosService: TermosService,
    private cloudinaryService: CloudinaryService,
  ) {}

  async create(dto: CreateUserDto & { termoVersao: string }, ip?: string, userAgent?: string) {
    if (!isValidCPF(dto.cpf)) {
      throw new BadRequestException('CPF inválido.');
    }

    const cpfHash = createHash(dto.cpf);
    const emailNormalizado = dto.email.toLowerCase().trim();

    const [existing, emailExisting] = await Promise.all([
      this.prisma.user.findUnique({ where: { cpfHash } }),
      this.prisma.user.findUnique({ where: { email: emailNormalizado } }),
    ]);

    if (existing) throw new ConflictException('CPF já cadastrado');
    if (emailExisting) throw new ConflictException('E-mail já cadastrado');

    if (dto.telefone) {
      const telefoneExisting = await this.prisma.user.findUnique({
        where: { telefone: dto.telefone },
      });
      if (telefoneExisting) throw new ConflictException('Telefone já cadastrado');
    }

    const vigente = await this.termosService.vigente();
    if (vigente.versao !== dto.termoVersao) {
      throw new BadRequestException(
        `Aceite a versão vigente do termo: "${vigente.versao}".`,
      );
    }

    const senhaHash = await bcrypt.hash(dto.senha, 10);
    const cpfEncrypted = this.cryptoService.encrypt(dto.cpf);

    const user = await this.prisma.$transaction(async (tx) => {
      const novoUser = await tx.user.create({
        data: {
          nome: dto.nome,
          email: emailNormalizado,
          senhaHash,
          cpfEncrypted,
          cpfHash,
          telefone: dto.telefone,
        },
      });

      await tx.aceiteTermo.create({
        data: {
          userId: novoUser.id,
          termoId: vigente.id,
          ip,
          userAgent,
        },
      });

      return novoUser;
    });

    const { senhaHash: _, cpfEncrypted: __, cpfHash: ___, ...result } = user;
    return result;
  }

  async findById(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        avatarUrl: true,
        status: true,
        createdAt: true,
        cpfEncrypted: true,
        diasAlertaVencimento: true,
      },
    });

    if (!user) {
      throw new BadRequestException('Usuário não encontrado');
    }

    const { cpfEncrypted, ...resto } = user;
    const cpf = cpfEncrypted ? this.cryptoService.decrypt(cpfEncrypted) : null;

    return { ...resto, cpf };
  }

  async update(
    id: number,
    dto: Partial<{
      nome: string;
      email: string;
      telefone: string;
      avatarUrl: string;
      diasAlertaVencimento: number;
    }>,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Usuário não encontrado');

    const emailNormalizado = dto.email ? dto.email.toLowerCase().trim() : undefined;

    if (emailNormalizado && emailNormalizado !== user.email) {
      const emailExisting = await this.prisma.user.findUnique({
        where: { email: emailNormalizado },
      });
      if (emailExisting && emailExisting.id !== id) {
        throw new ConflictException('E-mail já cadastrado');
      }
    }

    if (dto.telefone && dto.telefone !== user.telefone) {
      const telefoneExisting = await this.prisma.user.findUnique({
        where: { telefone: dto.telefone },
      });
      if (telefoneExisting && telefoneExisting.id !== id) {
        throw new ConflictException('Telefone já cadastrado');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { ...dto, ...(emailNormalizado ? { email: emailNormalizado } : {}) },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        avatarUrl: true,
        status: true,
        diasAlertaVencimento: true,
      },
    });

    return updated;
  }

  async remove(id: number) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Usuário não encontrado');

    await this.apagarArquivosDoUsuario(id);

    // O aceite do termo nao vai junto: ele e a prova de que esta pessoa concordou, e o proprio
    // termo reserva esse registro por ate cinco anos apos a exclusao. A chave estrangeira vira
    // nula quando o usuario sai, entao quem ele identificava precisa ficar gravado aqui antes.
    await this.prisma.aceiteTermo.updateMany({
      where: { userId: id },
      data: {
        titularNome: user.nome,
        titularEmail: user.email,
        titularCpf: user.cpfEncrypted,
        excluidoEm: new Date(),
      },
    });

    // O banco apaga em cascata o caminhao, documentos, abastecimentos, simulacoes e lancamentos.
    await this.prisma.user.delete({ where: { id } });

    const sobrou = await this.contarVinculos(id);
    if (sobrou > 0) {
      throw new InternalServerErrorException(
        'A exclusão não removeu todos os dados do usuário. Nenhum dado foi perdido; tente novamente.',
      );
    }

    return { message: 'Usuário excluído com sucesso!' };
  }

  // Os arquivos vivem fora do banco, entao a cascata nao os alcanca. Falha do Cloudinary nao pode
  // travar a exclusao: o titular tem direito a sair, e o arquivo orfao fica registrado no log.
  private async apagarArquivosDoUsuario(userId: number) {
    const [documentos, enviados] = await Promise.all([
      this.prisma.documento.findMany({
        where: { userId, publicId: { not: null } },
        select: { publicId: true },
      }),
      this.prisma.arquivoEnviado.findMany({
        where: { userId },
        select: { publicId: true },
      }),
    ]);

    const publicIds = new Set<string>();
    for (const doc of documentos) if (doc.publicId) publicIds.add(doc.publicId);
    for (const enviado of enviados) publicIds.add(enviado.publicId);

    for (const publicId of publicIds) {
      try {
        await this.cloudinaryService.deleteFile(publicId);
      } catch (err: unknown) {
        this.logger.warn(
          'Arquivo nao removido na exclusao da conta (publicId: ' +
            publicId +
            '): ' +
            (err instanceof Error ? err.message : 'erro desconhecido'),
        );
      }
    }
  }

  private async contarVinculos(userId: number) {
    const [usuario, caminhoes, documentos, abastecimentos, simulacoes, lancamentos] =
      await Promise.all([
        this.prisma.user.count({ where: { id: userId } }),
        this.prisma.caminhao.count({ where: { userId } }),
        this.prisma.documento.count({ where: { userId } }),
        this.prisma.abastecimento.count({ where: { userId } }),
        this.prisma.simulacaoFrete.count({ where: { userId } }),
        this.prisma.lancamento.count({ where: { userId } }),
      ]);

    return usuario + caminhoes + documentos + abastecimentos + simulacoes + lancamentos;
  }

  async alterarSenha(id: number, dto: { senhaAtual: string; novaSenha: string }) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Usuário não encontrado');

    const senhaValida = await bcrypt.compare(dto.senhaAtual, user.senhaHash);
    if (!senhaValida) {
      throw new BadRequestException('Senha atual incorreta.');
    }

    if (dto.novaSenha.length < 6) {
      throw new BadRequestException('A nova senha deve ter pelo menos 6 caracteres.');
    }

    const novaSenhaHash = await bcrypt.hash(dto.novaSenha, 10);

    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({ where: { userId: id } }),
      this.prisma.user.update({
        where: { id },
        data: { senhaHash: novaSenhaHash, tokenVersion: { increment: 1 } },
      }),
    ]);

    return { message: 'Senha alterada com sucesso.' };
  }
}
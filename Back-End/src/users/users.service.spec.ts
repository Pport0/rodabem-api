import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;

  const prisma = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(async () => 0),
    },
    caminhao: {
      findUnique: jest.fn(),
      count: jest.fn(async () => 0),
    },
    documento: {
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () => []),
    },
    abastecimento: {
      count: jest.fn(async () => 0),
    },
    simulacaoFrete: {
      count: jest.fn(async () => 0),
    },
    lancamento: {
      count: jest.fn(async () => 0),
    },
    arquivoEnviado: {
      findMany: jest.fn(async () => []),
    },
    passwordResetToken: {
      deleteMany: jest.fn(),
    },
    aceiteTermo: {
      create: jest.fn(),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    $transaction: jest.fn((argumento: unknown) =>
      typeof argumento === 'function'
        ? (argumento as (tx: unknown) => Promise<unknown>)(prisma)
        : Promise.all(argumento as Promise<unknown>[]),
    ),
  };

  const cryptoService = {
    encrypt: jest.fn((texto: string) => `cifrado:${texto}`),
    decrypt: jest.fn((texto: string) => texto.replace('cifrado:', '')),
  };

  const cloudinaryService = {
    deleteFile: jest.fn(),
  };

  const termosService = {
    vigente: jest.fn(),
    registrarAceite: jest.fn(),
    termoPendente: jest.fn().mockResolvedValue(false),
  };

  const userId = 1;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UsersService(
      prisma as any,
      cryptoService as any,
      termosService as any,
      cloudinaryService as any,
    );
  });

 






  it('deve lancar erro ao buscar usuario inexistente', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.findById(999)).rejects.toThrow(BadRequestException);
  });

 

  it('deve lancar erro ao atualizar usuario inexistente', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.update(999, { nome: 'Teste' }),
    ).rejects.toThrow(NotFoundException);
  });




  it('deve lancar erro ao excluir usuario inexistente', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
  });





  describe('cadastro - dados sensiveis', () => {
    const dtoValido = {
      nome: 'Gabriel',
      email: 'gabriel@example.com',
      senha: '123456',
      cpf: '529.982.247-25',
      telefone: '62999999999',
    };









    it('nao deve consultar o banco quando o cpf e invalido', async () => {
      await expect(
        service.create({ ...dtoValido, cpf: '00000000000' } as any),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    const cadastroSemConflito = () => {
      prisma.user.findUnique.mockResolvedValue(null);
      termosService.vigente.mockResolvedValue({ id: 7, versao: '1.0' });
      return { ...dtoValido, termoVersao: '1.0' } as any;
    };

    it('nao deve registrar o aceite quando a criacao do usuario falha', async () => {
      const dto = cadastroSemConflito();
      prisma.user.create.mockRejectedValue(new Error('banco indisponivel'));

      await expect(service.create(dto)).rejects.toThrow('banco indisponivel');

      expect(prisma.aceiteTermo.create).not.toHaveBeenCalled();
    });

    it('nao deve concluir o cadastro quando o registro do aceite falha', async () => {
      const dto = cadastroSemConflito();
      prisma.user.create.mockResolvedValue({ id: 1, ...dtoValido, senhaHash: 'h', cpfEncrypted: 'c', cpfHash: 'ch' });
      prisma.aceiteTermo.create.mockRejectedValue(new Error('aceite recusado'));

      await expect(service.create(dto)).rejects.toThrow('aceite recusado');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });



  });

  describe('consulta do proprio perfil', () => {

    it('deve devolver cpf nulo quando o usuario nao possui cpf cifrado', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        nome: 'Gabriel',
        cpfEncrypted: null,
      });

      const resultado = await service.findById(userId);

      expect(resultado.cpf).toBeNull();
    });


  });

  describe('exclusao da conta', () => {
    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue({ id: userId });
      prisma.user.delete.mockResolvedValue({ id: userId });
    });

    it('deve excluir a conta mesmo com caminhao, documentos e demais registros', async () => {
      prisma.caminhao.findUnique.mockResolvedValue({ id: 10, userId });

      const resultado = await service.remove(userId);

      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: userId } });
      expect(resultado.message).toBe('Usuário excluído com sucesso!');
    });

    it('deve apagar do armazenamento os arquivos do usuario', async () => {
      prisma.documento.findMany.mockResolvedValue([{ publicId: 'rodabem/cnh' }]);
      prisma.arquivoEnviado.findMany.mockResolvedValue([
        { publicId: 'rodabem/cnh' },
        { publicId: 'rodabem/enviado-sem-documento' },
      ]);

      await service.remove(userId);

      expect(cloudinaryService.deleteFile).toHaveBeenCalledWith('rodabem/cnh');
      expect(cloudinaryService.deleteFile).toHaveBeenCalledWith(
        'rodabem/enviado-sem-documento',
      );
      expect(cloudinaryService.deleteFile).toHaveBeenCalledTimes(2);
    });

    it('deve concluir a exclusao mesmo quando o armazenamento falha', async () => {
      prisma.documento.findMany.mockResolvedValue([{ publicId: 'rodabem/cnh' }]);
      cloudinaryService.deleteFile.mockRejectedValue(new Error('cloudinary fora'));

      const resultado = await service.remove(userId);

      expect(prisma.user.delete).toHaveBeenCalled();
      expect(resultado.message).toBe('Usuário excluído com sucesso!');
    });

    it('deve acusar quando algum registro do usuario sobrevive a exclusao', async () => {
      prisma.abastecimento.count.mockResolvedValue(4);

      await expect(service.remove(userId)).rejects.toThrow(
        /não removeu todos os dados/,
      );
    });
  });

  describe('troca de senha', () => {
    const bcrypt = require('bcrypt');

    it('deve verificar a senha atual antes de validar o tamanho da nova', async () => {
      const senhaHash = await bcrypt.hash('senha123', 10);
      prisma.user.findUnique.mockResolvedValue({ id: userId, senhaHash });

      await expect(
        service.alterarSenha(userId, { senhaAtual: 'errada', novaSenha: '1' }),
      ).rejects.toThrow('Senha atual incorreta.');
    });


    it('nao deve gravar nada quando a nova senha e curta demais', async () => {
      const senhaHash = await bcrypt.hash('senha123', 10);
      prisma.user.findUnique.mockResolvedValue({ id: userId, senhaHash });

      await expect(
        service.alterarSenha(userId, { senhaAtual: 'senha123', novaSenha: '12345' }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.user.update).not.toHaveBeenCalled();
    });


    it('nao deve mexer nos dados cadastrais ao trocar a senha', async () => {
      const senhaHash = await bcrypt.hash('senha123', 10);
      prisma.user.findUnique.mockResolvedValue({ id: userId, senhaHash });
      prisma.user.update.mockResolvedValue({ id: userId });

      await service.alterarSenha(userId, {
        senhaAtual: 'senha123',
        novaSenha: 'novaSenha456',
      });

      const { data } = prisma.user.update.mock.calls[0][0];

      expect(data).not.toHaveProperty('nome');
      expect(data).not.toHaveProperty('email');
      expect(data).not.toHaveProperty('telefone');
      expect(data).not.toHaveProperty('status');
      expect(data).not.toHaveProperty('cpfEncrypted');
    });

    it('deve encerrar as sessoes existentes ao trocar a senha', async () => {
      const senhaHash = await bcrypt.hash('senha123', 10);
      prisma.user.findUnique.mockResolvedValue({ id: userId, senhaHash });
      prisma.user.update.mockResolvedValue({ id: userId });

      await service.alterarSenha(userId, {
        senhaAtual: 'senha123',
        novaSenha: 'novaSenha456',
      });

      const { data } = prisma.user.update.mock.calls[0][0];

      expect(data.tokenVersion).toEqual({ increment: 1 });
    });

    it('deve recusar troca de senha de usuario inexistente', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.alterarSenha(999, { senhaAtual: 'x', novaSenha: 'novaSenha456' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('edicao de dados', () => {

    it('nao deve permitir alterar a senha por este caminho', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: userId });
      prisma.user.update.mockResolvedValue({ id: userId });

      await service.update(userId, { nome: 'Novo' });

      expect(prisma.user.update.mock.calls[0][0].data).toEqual({ nome: 'Novo' });
    });

    describe('e-mail e telefone de outra conta', () => {
      const atual = {
        id: userId,
        email: 'atual@example.com',
        telefone: '62999990000',
      };

      it('deve recusar e-mail que ja pertence a outro usuario, sem gravar', async () => {
        prisma.user.findUnique
          .mockResolvedValueOnce(atual)
          .mockResolvedValueOnce({ id: 2, email: 'outro@example.com' });

        await expect(
          service.update(userId, { email: 'outro@example.com' }),
        ).rejects.toThrow(new ConflictException('E-mail já cadastrado'));
        expect(prisma.user.findUnique).toHaveBeenLastCalledWith({
          where: { email: 'outro@example.com' },
        });
        expect(prisma.user.update).not.toHaveBeenCalled();
      });

      it('deve recusar telefone que ja pertence a outro usuario, sem gravar', async () => {
        prisma.user.findUnique
          .mockResolvedValueOnce(atual)
          .mockResolvedValueOnce({ id: 2, telefone: '62988887777' });

        await expect(
          service.update(userId, { telefone: '62988887777' }),
        ).rejects.toThrow(new ConflictException('Telefone já cadastrado'));
        expect(prisma.user.findUnique).toHaveBeenLastCalledWith({
          where: { telefone: '62988887777' },
        });
        expect(prisma.user.update).not.toHaveBeenCalled();
      });

      it('deve aceitar reenviar o proprio e-mail e telefone sem consultar outra conta', async () => {
        prisma.user.findUnique.mockResolvedValueOnce(atual);
        prisma.user.update.mockResolvedValue(atual);

        await service.update(userId, {
          nome: 'Novo',
          email: atual.email,
          telefone: atual.telefone,
        });

        expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
        expect(prisma.user.update).toHaveBeenCalled();
      });

      it('deve gravar e-mail e telefone novos que ninguem usa', async () => {
        prisma.user.findUnique
          .mockResolvedValueOnce(atual)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null);
        prisma.user.update.mockResolvedValue({
          ...atual,
          email: 'novo@example.com',
        });

        await service.update(userId, {
          email: 'novo@example.com',
          telefone: '62977776666',
        });

        expect(prisma.user.update.mock.calls[0][0].data).toEqual({
          email: 'novo@example.com',
          telefone: '62977776666',
        });
      });
    });
  });

});
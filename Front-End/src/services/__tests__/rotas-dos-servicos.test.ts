import { api } from '../api';
import { forgotPassword, resetPassword, signOut } from '../authService';
import { deleteCaminhao, updateCaminhao } from '../caminhaoService';
import { deleteDocumento, updateDocumento } from '../documentoService';
import { getHistoricoFrete, simularFrete } from '../freteService';
import {
  createLancamento,
  deleteLancamento,
  getLancamento,
  getRelatorioLancamentos,
  updateLancamento,
} from '../lancamentoService';
import { createUser, deleteUser, exportarMeusDados, updateUser } from '../userService';
import { enderecoDaArte, listarAnuncios } from '../anuncioService';

jest.mock('../api', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
    defaults: { baseURL: 'http://localhost:3000' },
  },
}));

beforeEach(() => jest.clearAllMocks());

describe('Auth', () => {
  it('deve encerrar a sessao no servidor pelo POST /auth/logout', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { message: 'ok' } } as never);

    await signOut();

    expect(api.post).toHaveBeenCalledWith('/auth/logout');
  });

  it('deve pedir a recuperacao de senha pelo POST /auth/forgot-password', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { message: 'generica' } } as never);

    await expect(forgotPassword('gabriel@example.com')).resolves.toEqual({ message: 'generica' });
    expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'gabriel@example.com' });
  });

  it('deve concluir a recuperacao pelo POST /auth/reset-password', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { message: 'ok' } } as never);

    await expect(
      resetPassword('gabriel@example.com', '12345678', '123456'),
    ).resolves.toEqual({ message: 'ok' });
    expect(api.post).toHaveBeenCalledWith('/auth/reset-password', {
      email: 'gabriel@example.com',
      codigo: '12345678',
      novaSenha: '123456',
    });
  });
});

describe('Caminhao', () => {
  it('deve editar o caminhao do usuario autenticado, sem informar identificador', async () => {
    jest.mocked(api.put).mockResolvedValue({ data: { caminhao: { id: 3 } } } as never);

    await updateCaminhao({ modelo: 'FH 460' } as never);

    expect(api.put).toHaveBeenCalledWith('/caminhao', { modelo: 'FH 460' });
  });

  it('deve excluir o caminhao do usuario autenticado', async () => {
    jest.mocked(api.delete).mockResolvedValue({ data: { message: 'ok' } } as never);

    await expect(deleteCaminhao()).resolves.toMatchObject({ message: 'ok' });
    expect(api.delete).toHaveBeenCalledWith('/caminhao');
  });
});

describe('Documento', () => {
  it('deve editar o documento pelo identificador', async () => {
    jest.mocked(api.put).mockResolvedValue({ data: { documento: { id: 7 } } } as never);

    await updateDocumento(7, { nome: 'CRLV' } as never);

    expect(api.put).toHaveBeenCalledWith('/documentos/7', { nome: 'CRLV' });
  });

  it('deve devolver nulo quando a resposta nao traz o documento', async () => {
    jest.mocked(api.put).mockResolvedValue({ data: { message: 'Atualizado' } } as never);

    await expect(updateDocumento(7, { nome: 'CRLV' } as never)).resolves.toBeNull();
  });

  it('deve excluir o documento pelo identificador', async () => {
    jest.mocked(api.delete).mockResolvedValue({ data: {} } as never);

    await deleteDocumento(7);

    expect(api.delete).toHaveBeenCalledWith('/documentos/7');
  });
});

describe('Frete', () => {
  it('deve enviar a simulacao para a rota de simular', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { valorMinimoAntt: 100 } } as never);

    await expect(
      simularFrete({ origem: 'A', destino: 'B' } as never),
    ).resolves.toMatchObject({ valorMinimoAntt: 100 });

    expect(api.post).toHaveBeenCalledWith('/frete/simular', { origem: 'A', destino: 'B' });
  });

  it('deve buscar o historico de simulacoes', async () => {
    jest.mocked(api.get).mockResolvedValue({
      data: { data: [{ id: 1 }], total: 1, page: 1, limit: 20, totalPaginas: 1 },
    } as never);

    await expect(getHistoricoFrete()).resolves.toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith('/frete/historico');
  });
});

describe('Usuario', () => {
  it('deve cadastrar pela rota publica de usuarios', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { id: 1 } } as never);

    await createUser({ nome: 'Gabriel', cpf: '52998224725', senha: '123456' } as never);

    expect(api.post).toHaveBeenCalledWith('/users', expect.objectContaining({ nome: 'Gabriel' }));
  });

  it('deve editar os dados pelo identificador do usuario', async () => {
    const dados = { nome: 'Gabriel', email: 'gabriel@example.com', telefone: null };
    jest.mocked(api.put).mockResolvedValue({ data: { id: 4, ...dados } } as never);

    await expect(updateUser(4, dados)).resolves.toMatchObject({ id: 4, nome: 'Gabriel' });
    expect(api.put).toHaveBeenCalledWith('/users/4', dados);
  });

  it('deve pedir a copia dos proprios dados sem informar identificador', async () => {
    jest.mocked(api.post).mockResolvedValue({ data: { message: 'enviado' } } as never);

    await expect(exportarMeusDados()).resolves.toMatchObject({ message: 'enviado' });
    expect(api.post).toHaveBeenCalledWith('/users/me/exportar');
  });

  it('deve excluir a conta pelo identificador do usuario', async () => {
    jest.mocked(api.delete).mockResolvedValue({ data: { message: 'ok' } } as never);

    await expect(deleteUser(4)).resolves.toMatchObject({ message: 'ok' });
    expect(api.delete).toHaveBeenCalledWith('/users/4');
  });
});

describe('Lancamento financeiro', () => {
  it('deve pedir o relatorio do periodo informado', async () => {
    const relatorio = { periodo: { dataInicio: '2026-12-01', dataFim: '2026-12-31' } };
    jest.mocked(api.get).mockResolvedValue({ data: relatorio } as never);

    await expect(
      getRelatorioLancamentos({ dataInicio: '2026-12-01', dataFim: '2026-12-31' }),
    ).resolves.toMatchObject(relatorio);

    // O periodo vai como parametro de consulta, nao no caminho: trocar isso quebra o filtro do mes
    // sem quebrar a tela, porque a tela dubla este modulo.
    expect(api.get).toHaveBeenCalledWith('/lancamentos/relatorio', {
      params: { dataInicio: '2026-12-01', dataFim: '2026-12-31' },
    });
  });

  it('deve buscar um lancamento pelo identificador', async () => {
    jest.mocked(api.get).mockResolvedValue({ data: { id: 7, valor: 250 } } as never);

    await expect(getLancamento(7)).resolves.toMatchObject({ id: 7 });
    expect(api.get).toHaveBeenCalledWith('/lancamentos/7');
  });

  it('deve criar o lancamento com o corpo recebido', async () => {
    const entrada = { tipo: 'DESPESA', categoria: 'PEDAGIO', valor: 42.5, descricao: 'Praca 3' };
    jest.mocked(api.post).mockResolvedValue({ data: { id: 9, ...entrada } } as never);

    await expect(createLancamento(entrada as never)).resolves.toMatchObject({ id: 9 });
    expect(api.post).toHaveBeenCalledWith('/lancamentos', entrada);
  });

  it('deve atualizar apenas os campos enviados', async () => {
    jest.mocked(api.patch).mockResolvedValue({ data: { id: 9, valor: 80 } } as never);

    await expect(updateLancamento(9, { valor: 80 })).resolves.toMatchObject({ valor: 80 });
    expect(api.patch).toHaveBeenCalledWith('/lancamentos/9', { valor: 80 });
  });

  it('deve excluir o lancamento pelo identificador', async () => {
    jest.mocked(api.delete).mockResolvedValue({ data: undefined } as never);

    await expect(deleteLancamento(9)).resolves.toBeUndefined();
    expect(api.delete).toHaveBeenCalledWith('/lancamentos/9');
  });
});

describe('Anuncios', () => {
  it('deve pedir os anuncios de um espaco pelo GET /anuncios', async () => {
    jest.mocked(api.get).mockResolvedValue({ data: { anuncios: [] } } as never);

    await expect(listarAnuncios('HOME_RODAPE')).resolves.toEqual([]);

    expect(api.get).toHaveBeenCalledWith('/anuncios', { params: { espaco: 'HOME_RODAPE' } });
  });

  it('deve montar o endereco da arte servida pela propria API', () => {
    expect(enderecoDaArte('/static/anuncios/posto-exemplo.png')).toBe(
      'http://localhost:3000/static/anuncios/posto-exemplo.png',
    );
  });

  it('deve respeitar a arte hospedada pelo proprio anunciante', () => {
    expect(enderecoDaArte('https://cdn.anunciante.com.br/banner.png')).toBe(
      'https://cdn.anunciante.com.br/banner.png',
    );
  });
});

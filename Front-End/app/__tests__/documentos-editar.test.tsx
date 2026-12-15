import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React, { ReactNode } from 'react';

import EditarDocumento from '../documentos/editar';
import { updateDocumento } from '@/services/documentoService';

// O prefixo `mock` nao e estilo: a fabrica de `jest.mock` e icada para o topo do arquivo e o
// Babel so permite que ela referencie variaveis com esse prefixo. Sem ele, a suite inteira
// falha ao carregar com "not allowed to reference any out-of-scope variables".
const mockMostrarToast = jest.fn();

// A tela usa do axios apenas `isAxiosError`. Importa-lo de verdade aqui derruba o primeiro
// render com "Cannot cancel a stream that already has a reader", vindo dos streams virtuais do
// Expo — falha de ambiente, nao da tela. Dublar so o que e usado evita carregar a biblioteca.
jest.mock('axios', () => ({
  __esModule: true,
  default: {
    isAxiosError: (erro: unknown) =>
      Boolean(erro && typeof erro === 'object' && 'isAxiosError' in erro),
  },
}));

jest.mock('@/services/documentoService', () => ({
  updateDocumento: jest.fn(),
}));

jest.mock('@/shared/ui/molecules/Toast', () => ({
  useToast: () => ({ show: mockMostrarToast }),
}));

jest.mock('@/utils/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));

// A data que o seletor devolve no proximo toque. Precisa do prefixo `mock` pelo mesmo motivo do
// toast acima: a fabrica de `jest.mock` e icada para o topo do arquivo.
let mockDataEscolhida = new Date('2027-05-20T12:00:00.000Z');

jest.mock('@react-native-community/datetimepicker', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return {
    __esModule: true,
    default: ({ onChange }: { onChange: (evento: unknown, data?: Date) => void }) => (
      <TouchableOpacity testID="escolher-data" onPress={() => onChange({}, mockDataEscolhida)}>
        <Text>seletor de data</Text>
      </TouchableOpacity>
    ),
  };
});

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

const CAMPO_NOME = 'Ex: CRLV, ANTT, Seguro';
const CAMPO_NUMERO = 'Número do documento';
const CAMPO_OBSERVAÇÃO = 'Observações adicionais (opcional)';

const parametros = {
  id: '7',
  nome: 'CRLV 2026',
  numero: 'ABC-123',
  dataEmissao: '2026-03-10T12:00:00.000Z',
  dataVencimento: '2027-03-10T12:00:00.000Z',
  observacao: 'documento do veiculo',
};

const montarTela = async (params: Record<string, unknown> = parametros) => {
  jest.mocked(useLocalSearchParams).mockReturnValue(params as never);

  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );

  return render(<EditarDocumento />, { wrapper });
};

const salvar = async () => fireEvent.press(screen.getByText('SALVAR ALTERAÇÕES'));

const renovar = async () => fireEvent.press(screen.getByText('REGISTRAR RENOVAÇÃO'));

/**
 * Escolhe uma data num dos campos em branco.
 *
 * O rotulo do campo fica fora do toque, entao a ancora e o proprio texto do campo vazio, e a
 * posicao importa: 0 e emissao, 1 e vencimento. No iOS o seletor continua montado depois da
 * escolha, por isso o toque vai sempre no ultimo que abriu.
 */
const escolherData = async (posicao: number, data: Date) => {
  mockDataEscolhida = data;
  await fireEvent.press(screen.getAllByText('DD/MM/AAAA')[posicao]);
  const seletores = screen.getAllByTestId('escolher-data');
  await fireEvent.press(seletores[seletores.length - 1]);
};

beforeEach(() => {
  mockMostrarToast.mockClear();
  jest.mocked(updateDocumento).mockResolvedValue({ id: 7 } as never);
});

describe('Edicao de documento - dados vindos da rota', () => {
  it('deve preencher o formulario com o que veio na navegacao', async () => {
    await montarTela();

    expect(screen.getByDisplayValue('CRLV 2026')).toBeTruthy();
    expect(screen.getByDisplayValue('ABC-123')).toBeTruthy();
    expect(screen.getByDisplayValue('documento do veiculo')).toBeTruthy();
    expect(screen.getByText('10/03/2026')).toBeTruthy();
    expect(screen.getByText('10/03/2027')).toBeTruthy();
  });

  it('deve usar o primeiro valor quando o parametro chega como lista', async () => {
    // O expo-router entrega array quando o mesmo parametro aparece mais de uma vez na URL.
    await montarTela({
      ...parametros,
      nome: ['CRLV 2026', 'ignorado'],
      numero: ['ABC-123'],
      dataEmissao: ['2026-03-10T12:00:00.000Z'],
    });

    expect(screen.getByDisplayValue('CRLV 2026')).toBeTruthy();
    expect(screen.getByDisplayValue('ABC-123')).toBeTruthy();
    expect(screen.getByText('10/03/2026')).toBeTruthy();
  });

  it('deve deixar a data em branco quando o parametro nao e uma data valida', async () => {
    await montarTela({ ...parametros, dataEmissao: 'nao-e-data' });

    expect(screen.getAllByText('DD/MM/AAAA')).toHaveLength(1);
  });

  it('deve deixar os campos vazios quando a navegacao nao traz nada', async () => {
    await montarTela({});

    expect(screen.getByPlaceholderText(CAMPO_NOME).props.value).toBe('');
    expect(screen.getByPlaceholderText(CAMPO_NUMERO).props.value).toBe('');
    expect(screen.getAllByText('DD/MM/AAAA')).toHaveLength(2);
  });
});

describe('Edicao de documento - validacao', () => {
  it.each([
    ['nome em branco', CAMPO_NOME, '   ', 'Nome do documento é obrigatório'],
    ['numero em branco', CAMPO_NUMERO, '  ', 'Número é obrigatório'],
  ])('nao deve salvar com %s', async (_, campo, valor, mensagem) => {
    await montarTela();

    await fireEvent.changeText(screen.getByPlaceholderText(campo), valor);
    await salvar();

    await waitFor(() => expect(screen.getByText(mensagem)).toBeTruthy());
    expect(updateDocumento).not.toHaveBeenCalled();
  });

  it('nao deve salvar sem as datas', async () => {
    await montarTela({ id: '7', nome: 'CRLV', numero: 'ABC-123' });

    await salvar();

    await waitFor(() =>
      expect(screen.getByText('Data de emissão obrigatória')).toBeTruthy(),
    );
    expect(screen.getByText('Data de vencimento obrigatória')).toBeTruthy();
    expect(updateDocumento).not.toHaveBeenCalled();
  });

  it('nao deve salvar com vencimento anterior a emissao', async () => {
    await montarTela({
      ...parametros,
      dataEmissao: '2027-03-10T12:00:00.000Z',
      dataVencimento: '2026-03-10T12:00:00.000Z',
    });

    await salvar();

    await waitFor(() =>
      expect(
        screen.getByText('A data de vencimento não pode ser anterior à emissão'),
      ).toBeTruthy(),
    );
    expect(updateDocumento).not.toHaveBeenCalled();
  });

  it('nao deve salvar quando a navegacao nao informa qual documento editar', async () => {
    // Sem id a tela nao tem o que atualizar. O aviso precisa aparecer, senao o botao parece
    // simplesmente nao funcionar.
    await montarTela({ ...parametros, id: undefined });

    await salvar();

    await waitFor(() =>
      expect(screen.getByText('Documento inválido para edição')).toBeTruthy(),
    );
    expect(updateDocumento).not.toHaveBeenCalled();
  });
});

describe('Edicao de documento - envio', () => {
  it('deve enviar os dados sem espacos sobrando e com as datas em ISO', async () => {
    await montarTela();

    await fireEvent.changeText(screen.getByPlaceholderText(CAMPO_NOME), '  CRLV 2026  ');
    await fireEvent.changeText(screen.getByPlaceholderText(CAMPO_NUMERO), ' ABC-123 ');
    await salvar();

    await waitFor(() => expect(updateDocumento).toHaveBeenCalled());

    const [id, enviado] = jest.mocked(updateDocumento).mock.calls[0];
    expect(id).toBe(7);
    expect(enviado).toMatchObject({
      nome: 'CRLV 2026',
      numero: 'ABC-123',
      dataEmissao: '2026-03-10T12:00:00.000Z',
      dataVencimento: '2027-03-10T12:00:00.000Z',
    });
  });

  it('deve apagar a observacao quando o usuario limpa o campo', async () => {
    // Apagar a observacao e dizer "nao tem". Mandar `""` gravaria string vazia, que depois
    // aparece como campo preenchido e em branco no cartao do documento.
    await montarTela();

    await fireEvent.changeText(screen.getByPlaceholderText(CAMPO_OBSERVAÇÃO), '   ');
    await salvar();

    await waitFor(() => expect(updateDocumento).toHaveBeenCalled());

    const [, enviado] = jest.mocked(updateDocumento).mock.calls[0];
    expect(enviado.observacao).toBe('');
  });

  it('deve voltar para a tela anterior quando a edicao da certo', async () => {
    await montarTela();
    await salvar();

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(mockMostrarToast).toHaveBeenCalledWith(
      'Documento atualizado com sucesso!',
      expect.anything(),
    );
  });

  it.each([
    [
      'mensagem simples',
      { isAxiosError: true, response: { data: { message: 'Numero ja usado.' } } },
      'Numero ja usado.',
    ],
    [
      'lista de mensagens',
      { isAxiosError: true, response: { data: { message: ['Data invalida.'] } } },
      'Data invalida.',
    ],
    ['erro sem corpo conhecido', new Error('falha de rede'), 'Erro ao atualizar documento'],
  ])('deve exibir %s quando a edicao falha', async (_, erro, esperado) => {
    jest.mocked(updateDocumento).mockRejectedValue(erro as never);

    await montarTela();
    await salvar();

    await waitFor(() =>
      expect(mockMostrarToast).toHaveBeenCalledWith(esperado, expect.anything()),
    );
    expect(router.back).not.toHaveBeenCalled();
  });
});


describe('Renovacao do documento', () => {
  const parametrosDeRenovacao = { ...parametros, renovar: '1' };

  it('deve chegar pedindo as datas novas, e nao repetindo as que venceram', async () => {
    // Repetir o vencimento vencido convida o motorista a salvar sem perceber, e o documento
    // continua expirado. O resto do cadastro fica, porque a renovacao nao muda nome nem numero.
    await montarTela(parametrosDeRenovacao);

    expect(screen.getByText('RENOVAR DOCUMENTO')).toBeTruthy();
    expect(screen.getByDisplayValue('CRLV 2026')).toBeTruthy();
    expect(screen.getByDisplayValue('ABC-123')).toBeTruthy();
    expect(screen.getAllByText('DD/MM/AAAA')).toHaveLength(2);
  });

  it('nao deve registrar a renovacao sem as datas novas', async () => {
    await montarTela(parametrosDeRenovacao);

    await renovar();

    await waitFor(() =>
      expect(screen.getByText('Data de emissão obrigatória')).toBeTruthy(),
    );
    expect(screen.getByText('Data de vencimento obrigatória')).toBeTruthy();
    expect(updateDocumento).not.toHaveBeenCalled();
  });

  it('deve gravar as datas novas no mesmo documento, sem criar outro', async () => {
    await montarTela(parametrosDeRenovacao);

    await escolherData(0, new Date('2027-05-20T12:00:00.000Z'));
    await escolherData(0, new Date('2032-05-20T12:00:00.000Z'));
    await renovar();

    await waitFor(() => expect(updateDocumento).toHaveBeenCalled());
    expect(updateDocumento).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        nome: 'CRLV 2026',
        numero: 'ABC-123',
        dataEmissao: '2027-05-20T12:00:00.000Z',
        dataVencimento: '2032-05-20T12:00:00.000Z',
      }),
    );
  });

  it('deve confirmar a renovacao e voltar para a lista', async () => {
    await montarTela(parametrosDeRenovacao);

    await escolherData(0, new Date('2027-05-20T12:00:00.000Z'));
    await escolherData(0, new Date('2032-05-20T12:00:00.000Z'));
    await renovar();

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(mockMostrarToast).toHaveBeenCalledWith(
      'Renovação registrada!',
      expect.anything(),
    );
  });
});

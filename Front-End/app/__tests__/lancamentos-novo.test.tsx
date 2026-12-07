import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React, { ReactNode } from 'react';

import NovoLancamento from '../lancamentos/novo';
import {
  createLancamento,
  getLancamento,
  updateLancamento,
} from '@/services/lancamentoService';
import { Toast } from '@/shared/ui/molecules/Toast';

jest.mock('@/services/lancamentoService', () => ({
  createLancamento: jest.fn(),
  updateLancamento: jest.fn(),
  getLancamento: jest.fn(),
}));
jest.mock('@/shared/ui/molecules/Toast', () => ({ Toast: { show: jest.fn() } }));
jest.mock('@/utils/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

const CAMPO_VALOR = 'Valor do lançamento';

const montarTela = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  await render(<NovoLancamento />, { wrapper });
};

describe('Tela de lancamento financeiro', () => {
  beforeEach(() => {
    jest.mocked(useLocalSearchParams).mockReturnValue({} as never);
    jest.mocked(createLancamento).mockResolvedValue({ id: 1 } as never);
    jest.mocked(updateLancamento).mockResolvedValue({ id: 1 } as never);
  });

  it('deve abrir oferecendo as categorias de receita', async () => {
    await montarTela();

    expect(screen.getByText('Frete')).toBeTruthy();
    expect(screen.queryByText('Pedágio')).toBeNull();
  });

  it('deve trocar as categorias oferecidas ao escolher despesa', async () => {
    await montarTela();

    await fireEvent.press(screen.getByText('Despesa'));

    await waitFor(() => expect(screen.getByText('Pedágio')).toBeTruthy());
    expect(screen.getByText('Manutenção')).toBeTruthy();
    expect(screen.queryByText('Frete')).toBeNull();
  });

  it('deve registrar a receita com o valor digitado com virgula', async () => {
    await montarTela();

    await fireEvent.changeText(screen.getByLabelText(CAMPO_VALOR), '150000');
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Frete Anapolis-Santos');
    await fireEvent.press(screen.getByText('REGISTRAR LANÇAMENTO'));

    await waitFor(() =>
      expect(createLancamento).toHaveBeenCalledWith({
        tipo: 'RECEITA',
        categoria: 'FRETE',
        valor: 1500,
        descricao: 'Frete Anapolis-Santos',
      }),
    );
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('deve recusar valor zero sem chamar a API', async () => {
    await montarTela();

    await fireEvent.changeText(screen.getByLabelText(CAMPO_VALOR), '0');
    await fireEvent.press(screen.getByText('REGISTRAR LANÇAMENTO'));

    await waitFor(() => expect(Toast.show).toHaveBeenCalled());
    expect(createLancamento).not.toHaveBeenCalled();
  });

  it('deve recusar envio sem valor informado', async () => {
    await montarTela();

    await fireEvent.press(screen.getByText('REGISTRAR LANÇAMENTO'));

    await waitFor(() => expect(Toast.show).toHaveBeenCalled());
    expect(createLancamento).not.toHaveBeenCalled();
  });

  it('deve carregar o lancamento existente para edicao', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '7' } as never);
    jest.mocked(getLancamento).mockResolvedValue({
      id: 7,
      tipo: 'DESPESA',
      categoria: 'PEDAGIO',
      valor: 120,
      descricao: 'praca da BR-060',
      data: '2026-11-10T12:00:00.000Z',
    } as never);

    await montarTela();

    await waitFor(() => expect(screen.getByText('SALVAR ALTERAÇÕES')).toBeTruthy());
    expect(screen.getByDisplayValue('120,00')).toBeTruthy();
    expect(screen.getByDisplayValue('praca da BR-060')).toBeTruthy();
  });

  it('deve salvar a alteracao no lancamento existente', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '7' } as never);
    jest.mocked(getLancamento).mockResolvedValue({
      id: 7,
      tipo: 'DESPESA',
      categoria: 'PEDAGIO',
      valor: 120,
      descricao: 'praca da BR-060',
      data: '2026-11-10T12:00:00.000Z',
    } as never);

    await montarTela();
    await waitFor(() => expect(screen.getByText('SALVAR ALTERAÇÕES')).toBeTruthy());

    await fireEvent.changeText(screen.getByLabelText(CAMPO_VALOR), '15000');
    await fireEvent.press(screen.getByText('SALVAR ALTERAÇÕES'));

    await waitFor(() =>
      expect(updateLancamento).toHaveBeenCalledWith(7, {
        tipo: 'DESPESA',
        categoria: 'PEDAGIO',
        valor: 150,
        descricao: 'praca da BR-060',
      }),
    );
  });

  it('deve avisar quando a API recusar o lancamento', async () => {
    jest.mocked(createLancamento).mockRejectedValue({
      response: { data: { message: ['Você precisa cadastrar um caminhão antes de registrar um lançamento.'] } },
    } as never);

    await montarTela();

    await fireEvent.changeText(screen.getByLabelText(CAMPO_VALOR), '5000');
    await fireEvent.press(screen.getByText('REGISTRAR LANÇAMENTO'));

    await waitFor(() =>
      expect(Toast.show).toHaveBeenCalledWith(
        'Você precisa cadastrar um caminhão antes de registrar um lançamento.',
        expect.objectContaining({ type: 'error' }),
      ),
    );
    expect(router.back).not.toHaveBeenCalled();
  });
});

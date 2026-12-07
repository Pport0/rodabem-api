import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React, { ReactNode } from 'react';

import FinanceiroScreen from '../financeiro';
import { getRelatorioLancamentos } from '@/services/lancamentoService';

jest.mock('@/services/lancamentoService', () => ({
  getRelatorioLancamentos: jest.fn(),
  deleteLancamento: jest.fn(),
}));
jest.mock('@/shared/ui/molecules/Toast', () => ({ Toast: { show: jest.fn() } }));
jest.mock('@/utils/queryClient', () => ({ queryClient: { invalidateQueries: jest.fn() } }));

const relatorio = (overrides: Record<string, unknown> = {}) => ({
  periodo: { dataInicio: null, dataFim: null },
  totalReceitas: 2700,
  totalDespesas: 720.02,
  totalCombustivel: 400.02,
  saldo: 1979.98,
  porCategoria: {
    receitas: { FRETE: 2400, OUTROS: 300 },
    despesas: { PEDAGIO: 120, OUTROS: 200, COMBUSTIVEL: 400.02 },
  },
  historico: [
    {
      id: 5,
      tipo: 'RECEITA',
      categoria: 'FRETE',
      valor: 2400,
      descricao: 'Fretes do mes',
      data: '2026-11-10T12:00:00.000Z',
      origem: 'lancamento',
    },
    {
      id: 7,
      tipo: 'DESPESA',
      categoria: 'OUTROS',
      valor: 200,
      descricao: 'lavagem',
      data: '2026-11-12T12:00:00.000Z',
      origem: 'lancamento',
    },
    {
      id: 8,
      tipo: 'RECEITA',
      categoria: 'OUTROS',
      valor: 300,
      descricao: 'carreto',
      data: '2026-11-14T12:00:00.000Z',
      origem: 'lancamento',
    },
  ],
  ...overrides,
});

const vazio = relatorio({
  totalReceitas: 0,
  totalDespesas: 0,
  totalCombustivel: 0,
  saldo: 0,
  porCategoria: { receitas: {}, despesas: {} },
  historico: [],
});

const montarTela = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  await render(<FinanceiroScreen />, { wrapper });
  await waitFor(() => expect(getRelatorioLancamentos).toHaveBeenCalled());
  await screen.findByText('HISTÓRICO DO MÊS');
};

const periodoConsultado = () => {
  const chamadas = jest.mocked(getRelatorioLancamentos).mock.calls;
  return chamadas[chamadas.length - 1][0];
};

const tituloDoMes = (data: Date) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
    .format(data)
    .toLocaleUpperCase('pt-BR');

describe('Tela financeira', () => {
  beforeEach(() => {
    jest.mocked(getRelatorioLancamentos).mockResolvedValue(relatorio() as any);
  });

  it('deve abrir no mes corrente', async () => {
    await montarTela();

    expect(screen.getAllByText(tituloDoMes(new Date())).length).toBeGreaterThan(0);
  });

  it('deve consultar o mes inteiro no fuso do aparelho', async () => {
    await montarTela();

    const { dataInicio, dataFim } = periodoConsultado();
    const hoje = new Date();
    const mes = String(hoje.getMonth() + 1).padStart(2, '0');
    const ultimoDia = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();

    expect(dataInicio).toMatch(
      new RegExp(`^${hoje.getFullYear()}-${mes}-01T00:00:00\\.000[+-]\\d{2}:\\d{2}$`),
    );
    expect(dataFim).toMatch(
      new RegExp(
        `^${hoje.getFullYear()}-${mes}-${String(ultimoDia).padStart(2, '0')}T23:59:59\\.999[+-]\\d{2}:\\d{2}$`,
      ),
    );
  });

  it('deve manter o periodo fechado ao navegar para o mes anterior', async () => {
    await montarTela();

    await fireEvent.press(screen.getByLabelText('Mês anterior'));

    const anterior = new Date();
    anterior.setDate(1);
    anterior.setMonth(anterior.getMonth() - 1);
    const mes = String(anterior.getMonth() + 1).padStart(2, '0');
    const ultimoDia = new Date(anterior.getFullYear(), anterior.getMonth() + 1, 0).getDate();

    await waitFor(() => {
      const { dataInicio, dataFim } = periodoConsultado();
      expect(dataInicio.startsWith(`${anterior.getFullYear()}-${mes}-01T00:00:00`)).toBe(true);
      expect(
        dataFim.startsWith(
          `${anterior.getFullYear()}-${mes}-${String(ultimoDia).padStart(2, '0')}T23:59:59`,
        ),
      ).toBe(true);
    });
    const titulo = await screen.findAllByText(tituloDoMes(anterior));
    expect(titulo.length).toBeGreaterThan(0);
  });

  it('deve separar receita e despesa da mesma categoria em blocos diferentes', async () => {
    await montarTela();

    expect(screen.getByText('RECEITAS POR CATEGORIA')).toBeTruthy();
    expect(screen.getByText('DESPESAS POR CATEGORIA')).toBeTruthy();
    expect(screen.getAllByText('Outros').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('R$ 300,00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('R$ 200,00').length).toBeGreaterThan(0);
    expect(screen.queryByText('R$ 500,00')).toBeNull();
  });

  it('cada bloco de categorias deve somar o indicador correspondente', async () => {
    await montarTela();

    const dados = relatorio();
    const receitas = Object.values(dados.porCategoria.receitas).reduce((a, b) => a + b, 0);
    const despesas = Object.values(dados.porCategoria.despesas).reduce((a, b) => a + b, 0);

    expect(receitas).toBe(dados.totalReceitas);
    expect(despesas).toBe(dados.totalDespesas);
    expect(screen.getAllByText('R$ 2.700,00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('R$ 720,02').length).toBeGreaterThan(0);
  });

  it('nao deve listar categoria sem lancamento no mes', async () => {
    jest.mocked(getRelatorioLancamentos).mockResolvedValue(
      relatorio({
        porCategoria: { receitas: { FRETE: 2400 }, despesas: { COMBUSTIVEL: 400.02 } },
      }) as any,
    );

    await montarTela();

    expect(screen.queryByText('Pedágio')).toBeNull();
    expect(screen.getAllByText('Frete').length).toBeGreaterThan(0);
  });

  it('deve nomear o mes quando nao houver lancamento', async () => {
    jest.mocked(getRelatorioLancamentos).mockResolvedValue(vazio as any);

    await montarTela();

    const mesPorExtenso = new Intl.DateTimeFormat('pt-BR', {
      month: 'long',
      year: 'numeric',
    }).format(new Date());

    expect(screen.getByText(`Nenhum lançamento em ${mesPorExtenso}`)).toBeTruthy();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React, { ReactNode } from 'react';

import MeusDocumentos from '../meusDocumentos';
import { getDocumentos } from '@/services/documentoService';

jest.mock('@/services/documentoService', () => ({ getDocumentos: jest.fn() }));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));

const documento = (sobrescreve: Record<string, unknown> = {}) => ({
  id: 1,
  nome: 'CRLV 2026',
  numero: 'ABC-123',
  dataEmissao: '2026-01-01T12:00:00.000Z',
  dataVencimento: '2027-01-01T12:00:00.000Z',
  observacao: null,
  caminhaoId: null,
  vinculo: 'MOTORISTA',
  status: 'VALIDO',
  userId: 1,
  ...sobrescreve,
});

const montar = async (documentos: unknown[] = []) => {
  jest.mocked(getDocumentos).mockResolvedValue(documentos as never);

  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );

  return render(<MeusDocumentos />, { wrapper });
};

describe('Meus documentos', () => {
  it('deve listar os documentos do motorista', async () => {
    await montar([
      documento({ id: 1, nome: 'CRLV 2026' }),
      documento({ id: 2, nome: 'CNH' }),
    ]);

    await waitFor(() => expect(screen.getByText('CRLV 2026')).toBeTruthy());
    expect(screen.getByText('CNH')).toBeTruthy();
  });

  it('deve levar o documento vencido para a renovacao, com as datas pedidas de novo', async () => {
    // O cartao do documento vencido oferece REGISTRAR RENOVACAO. Ate 15/12/2026 o botao existia
    // sem acao nenhuma: aparecia na hora certa e nao fazia nada ao ser tocado.
    await montar([documento({ id: 4, nome: 'CNH', status: 'EXPIRADO' })]);

    await waitFor(() => expect(screen.getByText('REGISTRAR RENOVAÇÃO')).toBeTruthy());
    await fireEvent.press(screen.getByText('REGISTRAR RENOVAÇÃO'));

    expect(router.push).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/documentos/editar',
        params: expect.objectContaining({ id: '4', nome: 'CNH', renovar: '1' }),
      }),
    );
  });

  it('deve levar a edicao comum sem pedir renovacao', async () => {
    await montar([documento({ id: 4, nome: 'CNH', status: 'EXPIRADO' })]);

    await waitFor(() => expect(screen.getByLabelText('Editar documento')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Editar documento'));

    expect(router.push).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/documentos/editar',
        params: expect.not.objectContaining({ renovar: '1' }),
      }),
    );
  });

  it('deve orientar quem ainda nao cadastrou nenhum documento', async () => {
    await montar([]);

    await waitFor(() =>
      expect(screen.getByText('Nenhum documento cadastrado')).toBeTruthy(),
    );
    expect(screen.getByText('Adicione seus documentos de motorista')).toBeTruthy();
  });

  it('deve oferecer o cadastro mesmo com a lista vazia', async () => {
    // O botao fica fora da lista, no rodape: sem documento nenhum o usuario precisa ter por
    // onde comecar.
    await montar([]);

    await waitFor(() => expect(screen.getByText('ADICIONAR DOCUMENTO')).toBeTruthy());

    await fireEvent.press(screen.getByText('ADICIONAR DOCUMENTO'));

    expect(router.push).toHaveBeenCalledWith('/documentos/novo');
  });

  it('deve mostrar falha de carregamento e permitir tentar novamente', async () => {
    jest.mocked(getDocumentos).mockRejectedValueOnce(new Error('Sem conexão'));
    jest.mocked(getDocumentos).mockResolvedValueOnce([documento({ nome: 'CRLV após retry' })] as never);
    await montar([]);

    await waitFor(() => expect(screen.getByText('Não foi possível carregar seus documentos.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Tentar carregar novamente' }));
    await waitFor(() => expect(screen.getByText('CRLV após retry')).toBeTruthy());
  });
});

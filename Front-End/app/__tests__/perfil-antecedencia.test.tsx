import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React, { ReactNode } from 'react';

import Perfil from '../perfil';
import { getMeuCaminhao } from '@/services/caminhaoService';
import { getMeuPerfil, updateDiasAlertaVencimento } from '@/services/userService';
import { useUser } from '@/hooks/useUser';
import { useAuth } from '@/contexts/authContext';

const novoCliente = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } },
  });

const mockClienteAtual = { current: novoCliente() };

jest.mock('@/services/caminhaoService', () => ({ getMeuCaminhao: jest.fn() }));
jest.mock('@/services/userService', () => ({
  getMeuPerfil: jest.fn(),
  deleteUser: jest.fn(),
  exportarMeusDados: jest.fn(),
  updateDiasAlertaVencimento: jest.fn(),
}));
jest.mock('@/services/vencimentoNotifications', () => ({
  getNotificationPermission: jest.fn(async () => ({ granted: false, status: 'undetermined' })),
  getNotificationPreference: jest.fn(async () => false),
  requestNotificationPermission: jest.fn(async () => false),
  setNotificationPreference: jest.fn(async () => undefined),
  syncExpiryNotifications: jest.fn(async () => undefined),
}));
jest.mock('@/hooks/useUser', () => ({ useUser: jest.fn() }));
jest.mock('@/contexts/authContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/shared/ui/molecules/Toast', () => ({ Toast: { show: jest.fn() } }));
jest.mock('@/utils/queryClient', () => ({
  get queryClient() {
    return mockClienteAtual.current;
  },
}));

const perfilCompleto = {
  id: 1,
  nome: 'Gabriel Silva',
  email: 'gabriel@example.com',
  telefone: '62999999999',
  cpf: '529.982.247-25',
  diasAlertaVencimento: 30,
};

const montarTela = async () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={mockClienteAtual.current}>{children}</QueryClientProvider>
  );

  await render(<Perfil />, { wrapper });
  await screen.findByText('ALERTAS DE VENCIMENTO');
  await screen.findByText(perfilCompleto.cpf);
};

describe('Perfil - antecedencia dos alertas', () => {
  beforeEach(() => {
    mockClienteAtual.current = novoCliente();
    jest.mocked(useUser).mockReturnValue({ user: null } as any);
    jest.mocked(useAuth).mockReturnValue({ logout: jest.fn() } as any);
    jest.mocked(getMeuPerfil).mockResolvedValue(perfilCompleto as any);
    jest.mocked(getMeuCaminhao).mockResolvedValue(null);
    jest
      .mocked(updateDiasAlertaVencimento)
      .mockResolvedValue({ ...perfilCompleto, cpf: undefined, diasAlertaVencimento: 7 } as any);
  });

  it('deve oferecer as quatro antecedencias previstas', async () => {
    await montarTela();

    expect(screen.getByText('7 dias')).toBeTruthy();
    expect(screen.getByText('15 dias')).toBeTruthy();
    expect(screen.getByText('30 dias')).toBeTruthy();
    expect(screen.getByText('60 dias')).toBeTruthy();
  });

  it('deve salvar a antecedencia escolhida', async () => {
    await montarTela();

    fireEvent.press(screen.getByText('7 dias'));

    await waitFor(() => expect(updateDiasAlertaVencimento).toHaveBeenCalledWith(7));
  });

  it('deve manter os dados do perfil visiveis depois de trocar a antecedencia', async () => {
    await montarTela();

    expect(screen.getByText('529.982.247-25')).toBeTruthy();

    fireEvent.press(screen.getByText('7 dias'));
    await waitFor(() => expect(updateDiasAlertaVencimento).toHaveBeenCalled());

    await waitFor(() => {
      expect(screen.getByText('529.982.247-25')).toBeTruthy();
      expect(screen.getAllByText('Gabriel Silva').length).toBeGreaterThan(0);
      expect(screen.getByText('62999999999')).toBeTruthy();
      expect(screen.getByText('gabriel@example.com')).toBeTruthy();
    });
  });

  it('nao deve reenviar a antecedencia que ja esta valendo', async () => {
    await montarTela();

    fireEvent.press(screen.getByText('30 dias'));

    await waitFor(() => expect(screen.getByText('30 dias')).toBeTruthy());
    expect(updateDiasAlertaVencimento).not.toHaveBeenCalled();
  });
});

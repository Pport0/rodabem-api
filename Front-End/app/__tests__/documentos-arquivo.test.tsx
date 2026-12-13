import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { ReactNode } from 'react';

import DocumentoArquivo from '../documentos/arquivo/[id]';
import { getDocumentoArquivoUrl } from '@/services/documentoService';

jest.mock('@/services/documentoService', () => ({ getDocumentoArquivoUrl: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
  Stack: { Screen: () => null },
}));

const URL_ASSINADA =
  'https://res.cloudinary.com/demo/image/authenticated/s--abc123--/rodabem/cnh.jpg';

const montarTela = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  await render(<DocumentoArquivo />, { wrapper });
};

describe('Tela do arquivo do documento', () => {
  beforeEach(() => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '7' } as never);
    jest.mocked(getDocumentoArquivoUrl).mockResolvedValue(URL_ASSINADA);
    jest.mocked(WebBrowser.openBrowserAsync).mockResolvedValue({ type: 'opened' } as never);
  });

  it('deve pedir a url do arquivo ao servidor, pelo identificador do documento', async () => {
    await montarTela();

    await waitFor(() => expect(getDocumentoArquivoUrl).toHaveBeenCalledWith(7));
  });

  it('deve exibir a imagem recebida', async () => {
    await montarTela();

    const imagem = await screen.findByLabelText('Arquivo anexado ao documento');
    expect(imagem.props.source).toEqual({ uri: URL_ASSINADA });
  });

  it('deve abrir o pdf no navegador do aplicativo', async () => {
    jest
      .mocked(getDocumentoArquivoUrl)
      .mockResolvedValue('https://res.cloudinary.com/demo/raw/authenticated/s--x--/cnh.pdf');

    await montarTela();

    await waitFor(() =>
      expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
        'https://res.cloudinary.com/demo/raw/authenticated/s--x--/cnh.pdf',
      ),
    );
    expect(screen.getByText('O PDF foi aberto no navegador do aplicativo.')).toBeTruthy();
  });

  it('deve permitir abrir o pdf de novo sem sair da tela', async () => {
    jest
      .mocked(getDocumentoArquivoUrl)
      .mockResolvedValue('https://res.cloudinary.com/demo/raw/authenticated/s--x--/cnh.pdf');

    await montarTela();
    await waitFor(() => expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(1));

    await fireEvent.press(screen.getByText('Abrir PDF novamente'));

    await waitFor(() => expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(2));
  });

  it('deve avisar quando o pdf nao abre', async () => {
    jest
      .mocked(getDocumentoArquivoUrl)
      .mockResolvedValue('https://res.cloudinary.com/demo/raw/authenticated/s--x--/cnh.pdf');
    jest.mocked(WebBrowser.openBrowserAsync).mockRejectedValue(new Error('sem navegador'));

    await montarTela();

    expect(await screen.findByText('Não foi possível abrir o PDF.')).toBeTruthy();
  });

  it('deve oferecer nova tentativa quando a url nao vem', async () => {
    jest.mocked(getDocumentoArquivoUrl).mockRejectedValue(new Error('404'));

    await montarTela();

    expect(
      await screen.findByText('Não foi possível abrir o arquivo deste documento.'),
    ).toBeTruthy();

    jest.mocked(getDocumentoArquivoUrl).mockResolvedValue(URL_ASSINADA);
    await fireEvent.press(screen.getByText('Tentar novamente'));

    expect(await screen.findByLabelText('Arquivo anexado ao documento')).toBeTruthy();
  });

  it('nao deve consultar o servidor quando o identificador e invalido', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'abc' } as never);

    await montarTela();

    expect(screen.getByText('Documento inválido.')).toBeTruthy();
    expect(getDocumentoArquivoUrl).not.toHaveBeenCalled();
  });
});

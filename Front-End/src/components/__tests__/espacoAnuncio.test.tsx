import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React, { ReactNode } from 'react';
import { Linking } from 'react-native';

import { EspacoAnuncio } from '../espacoAnuncio';
import { listarAnuncios } from '@/services/anuncioService';

jest.mock('@/services/anuncioService', () => ({
  listarAnuncios: jest.fn(),
  enderecoDaArte: (caminho: string) => `http://api.de.bancada${caminho}`,
}));

const anuncio = (extra: Record<string, unknown> = {}) => ({
  id: 1,
  anunciante: 'Posto Exemplo',
  imagemUrl: '/static/anuncios/posto-exemplo.png',
  textoAlternativo: 'Posto Exemplo: diesel S-10 e banho quente na BR-153.',
  destinoUrl: null,
  ...extra,
});

const montar = async (espaco: 'HOME_RODAPE' | 'FRETE_RESULTADO' = 'HOME_RODAPE') => {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );

  return render(<EspacoAnuncio espaco={espaco} />, { wrapper });
};

const artes = () =>
  screen.root?.queryAll((no) => typeof no.type === 'string' && no.type.includes('Image')) ?? [];

describe('EspacoAnuncio', () => {
  it('deve exibir a arte que o anunciante enviou', async () => {
    jest.mocked(listarAnuncios).mockResolvedValue([anuncio()] as never);

    await montar();

    await waitFor(() => expect(artes()).toHaveLength(1));

    expect(artes()[0].props.source).toEqual({
      uri: 'http://api.de.bancada/static/anuncios/posto-exemplo.png',
    });
  });

  // RNE-14: "sempre identificados como tal" — inclusive o segundo, que pode ficar sozinho na tela.
  it('deve identificar cada banner como patrocinado', async () => {
    jest.mocked(listarAnuncios).mockResolvedValue([
      anuncio({ id: 1 }),
      anuncio({ id: 2, anunciante: 'Oficina Modelo', imagemUrl: '/static/anuncios/oficina.png' }),
    ] as never);

    await montar();

    await waitFor(() => expect(artes()).toHaveLength(2));

    expect(screen.getAllByText('PATROCINADO')).toHaveLength(2);
  });

  it('deve descrever o banner para quem usa leitor de tela', async () => {
    jest.mocked(listarAnuncios).mockResolvedValue([anuncio()] as never);

    await montar();

    await waitFor(() => expect(artes()).toHaveLength(1));

    expect(
      screen.getByLabelText(
        'Publicidade. Posto Exemplo. Posto Exemplo: diesel S-10 e banho quente na BR-153.',
      ),
    ).toBeTruthy();
  });

  it('nao deve ocupar espaco na tela quando nao ha anuncio', async () => {
    jest.mocked(listarAnuncios).mockResolvedValue([] as never);

    const { toJSON } = await montar();

    await waitFor(() => expect(listarAnuncios).toHaveBeenCalled());

    expect(toJSON()).toBeNull();
  });

  // RNE-14: publicidade nao compromete a funcionalidade principal, nem com erro de rede.
  it('nao deve exibir nada quando a consulta ao anuncio falha', async () => {
    jest.mocked(listarAnuncios).mockRejectedValue(new Error('Network Error'));

    const { toJSON } = await montar();

    await waitFor(() => expect(listarAnuncios).toHaveBeenCalled());

    await waitFor(() => expect(toJSON()).toBeNull());
    expect(screen.queryByText(/erro|não foi possível/i)).toBeNull();
  });

  it('deve pedir os anuncios do espaco em que foi colocado', async () => {
    jest.mocked(listarAnuncios).mockResolvedValue([] as never);

    await montar('FRETE_RESULTADO');

    await waitFor(() => expect(listarAnuncios).toHaveBeenCalledWith('FRETE_RESULTADO'));
  });

  it('deve abrir o destino do banner que tem link', async () => {
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    jest
      .mocked(listarAnuncios)
      .mockResolvedValue([anuncio({ destinoUrl: 'https://exemplo.com.br/oferta' })] as never);

    await montar();

    await waitFor(() => expect(artes()).toHaveLength(1));
    fireEvent.press(screen.getByLabelText(/^Publicidade\. Posto Exemplo\./));

    expect(abrir).toHaveBeenCalledWith('https://exemplo.com.br/oferta');
    abrir.mockRestore();
  });

  it('nao deve abrir nada no banner sem link de destino', async () => {
    const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    jest.mocked(listarAnuncios).mockResolvedValue([anuncio({ destinoUrl: null })] as never);

    await montar();

    await waitFor(() => expect(artes()).toHaveLength(1));
    fireEvent.press(screen.getByLabelText(/^Publicidade\. Posto Exemplo\./));

    expect(abrir).not.toHaveBeenCalled();
    abrir.mockRestore();
  });
});

import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';

import { useLocalizacaoAtual } from '../useLocalizacaoAtual';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

const permissaoConcedida = () =>
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({
    granted: true,
  } as never);

describe('Localizacao do abastecimento', () => {
  beforeEach(() => jest.clearAllMocks());

  afterEach(() => jest.useRealTimers());

  it('deve entregar as coordenadas quando o aparelho responde', async () => {
    permissaoConcedida();
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
      coords: { latitude: -16.3, longitude: -48.9 },
    } as never);

    const { result } = await renderHook(() => useLocalizacaoAtual(true));

    await waitFor(() => expect(result.current.status).toBe('capturada'));
    expect(result.current.coordenadas).toEqual({ latitude: -16.3, longitude: -48.9 });
  });

  it('deve desistir quando o aparelho nao devolve a posicao, em vez de ficar buscando para sempre', async () => {
    jest.useFakeTimers();
    permissaoConcedida();
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockReturnValue(new Promise(() => {}) as never);

    const { result } = await renderHook(() => useLocalizacaoAtual(true));

    await act(async () => {
      await Promise.resolve();
      jest.advanceTimersByTime(12000);
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.status).toBe('indisponivel'));
    expect(result.current.coordenadas).toBeNull();
  });

  it('deve informar quando o usuario recusa a permissao', async () => {
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue({ granted: false } as never);

    const { result } = await renderHook(() => useLocalizacaoAtual(true));

    await waitFor(() => expect(result.current.status).toBe('negada'));
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('nao deve pedir permissao enquanto a busca nao for acionada', async () => {
    const { result } = await renderHook(() => useLocalizacaoAtual(false));

    expect(result.current.status).toBe('inativa');
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });
});

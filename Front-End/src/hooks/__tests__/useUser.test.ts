import { renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { avisarUsuarioAtualizado, useUser } from '../useUser';

const chaveUsuario = process.env.EXPO_PUBLIC_USER_KEY || 'rodabem_user';

const armazenar = (valor: string | null) =>
  jest.mocked(SecureStore.getItem).mockReturnValue(valor as any);

const montar = async () => {
  const { result } = await renderHook(() => useUser());
  return result;
};

describe('useUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    armazenar(null);
    avisarUsuarioAtualizado();
  });

  it('deve ler o usuario da chave configurada', async () => {
    armazenar(null);
    avisarUsuarioAtualizado();

    await montar();

    expect(SecureStore.getItem).toHaveBeenCalledWith(chaveUsuario);
  });

  it('deve devolver o usuario desserializado', async () => {
    const usuario = { id: 1, nome: 'Gabriel', email: 'gabriel@example.com' };
    armazenar(JSON.stringify(usuario));
    avisarUsuarioAtualizado();

    const result = await montar();

    expect(result.current.user).toEqual(usuario);
  });

  it('deve devolver nulo quando nao ha usuario armazenado', async () => {
    armazenar(null);
    avisarUsuarioAtualizado();

    const result = await montar();

    expect(result.current.user).toBeNull();
  });

  it('deve devolver nulo quando o valor armazenado e vazio', async () => {
    armazenar('');
    avisarUsuarioAtualizado();

    const result = await montar();

    expect(result.current.user).toBeNull();
  });

  it('deve preservar os campos do usuario armazenado', async () => {
    const usuario = {
      id: 7,
      nome: 'Gabriel Silva',
      email: 'gabriel@example.com',
      telefone: '62999999999',
      cpf: '52998224725',
    };
    armazenar(JSON.stringify(usuario));
    avisarUsuarioAtualizado();

    const result = await montar();

    expect(result.current.user?.nome).toBe('Gabriel Silva');
    expect(result.current.user?.telefone).toBe('62999999999');
  });

  it('nao deve derrubar a tela quando o armazenamento esta corrompido', async () => {
    armazenar('nao-e-json');
    avisarUsuarioAtualizado();

    const result = await montar();

    expect(result.current.user).toBeNull();
  });

  it('deve refletir a troca de nome sem precisar reabrir o aplicativo', async () => {
    armazenar(JSON.stringify({ id: 1, nome: 'Gabriel' }));
    avisarUsuarioAtualizado();

    const result = await montar();
    expect(result.current.user?.nome).toBe('Gabriel');

    armazenar(JSON.stringify({ id: 1, nome: 'Gabriel Silva' }));
    avisarUsuarioAtualizado();

    await waitFor(() => expect(result.current.user?.nome).toBe('Gabriel Silva'));
  });
});

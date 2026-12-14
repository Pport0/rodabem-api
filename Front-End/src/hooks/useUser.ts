import { User } from "@/@types/user";
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

const CHAVE = process.env.EXPO_PUBLIC_USER_KEY || 'rodabem_user';

const ouvintes = new Set<() => void>();
let instantaneo: string | null | undefined;

function lerArmazenamento(): string | null {
    try {
        return SecureStore.getItem(CHAVE) ?? null;
    } catch {
        return null;
    }
}

function assinar(ouvinte: () => void) {
    ouvintes.add(ouvinte);
    return () => {
        ouvintes.delete(ouvinte);
    };
}

function obterInstantaneo(): string | null {
    if (instantaneo === undefined) instantaneo = lerArmazenamento();
    return instantaneo;
}

// Gravar no SecureStore nao dispara render nenhum. Quem altera o usuario avisa por aqui, para a
// saudacao da home, o menu e o cabecalho acompanharem sem precisar reabrir o aplicativo.
export function avisarUsuarioAtualizado() {
    instantaneo = lerArmazenamento();
    ouvintes.forEach((ouvinte) => ouvinte());
}

function desserializar(bruto: string | null): User | null {
    if (!bruto) return null;
    try {
        return JSON.parse(bruto) as User;
    } catch {
        // Armazenamento corrompido nao pode derrubar a tela: quem le trata como sessao ausente.
        return null;
    }
}

export function useUser() {
    const userRaw = useSyncExternalStore(assinar, obterInstantaneo, obterInstantaneo);

    return { user: desserializar(userRaw) };
}

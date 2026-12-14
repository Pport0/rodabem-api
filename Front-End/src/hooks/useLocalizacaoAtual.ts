import * as Location from "expo-location";
import { useEffect, useState } from "react";

export type StatusLocalizacao = "inativa" | "buscando" | "capturada" | "negada" | "indisponivel";

export interface Coordenadas {
  latitude: number;
  longitude: number;
}

// Posicao do aparelho para registrar onde o abastecimento foi feito (#30).
// Recusa ou falha nunca bloqueiam o cadastro: o motorista segue preenchendo o posto a mao.
export function useLocalizacaoAtual(ativa: boolean) {
  const [coordenadas, setCoordenadas] = useState<Coordenadas | null>(null);
  const [status, setStatus] = useState<StatusLocalizacao>("inativa");

  useEffect(() => {
    if (!ativa) return;
    let montado = true;
    let cronometro: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      setStatus("buscando");
      try {
        const permissao = await Location.requestForegroundPermissionsAsync();
        if (!permissao?.granted) {
          if (montado) setStatus("negada");
          return;
        }

        // Sem prazo, a promessa pode nunca resolver (GPS desligado, sob cobertura, emulador sem
        // posicao fixada) e o aviso de "obtendo a localizacao" fica na tela para sempre.
        // Doze segundos: tempo de um GPS frio conseguir o primeiro ponto em ceu aberto.
        const posicao = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise<never>((_, rejeitar) => {
            cronometro = setTimeout(() => rejeitar(new Error("tempo esgotado")), 12_000);
          }),
        ]);
        if (!montado) return;
        setCoordenadas({
          latitude: posicao.coords.latitude,
          longitude: posicao.coords.longitude,
        });
        setStatus("capturada");
      } catch {
        if (montado) setStatus("indisponivel");
      } finally {
        if (cronometro) clearTimeout(cronometro);
      }
    })();

    return () => {
      montado = false;
      if (cronometro) clearTimeout(cronometro);
    };
  }, [ativa]);

  return { coordenadas, status };
}

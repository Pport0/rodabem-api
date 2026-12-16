import { api } from "./api";

export type EspacoAnuncio = "HOME_RODAPE" | "FRETE_RESULTADO";

export interface Anuncio {
  id: number;
  anunciante: string;
  imagemUrl: string;
  textoAlternativo: string;
  destinoUrl: string | null;
}

// A arte servida pela própria API vem como caminho relativo: gravar a URL inteira amarraria o
// anúncio a um ambiente. Anunciante que hospeda sozinho manda a URL completa, e ela passa direto.
export function enderecoDaArte(imagemUrl: string): string {
  if (/^https?:\/\//i.test(imagemUrl)) return imagemUrl;
  return `${(api.defaults.baseURL ?? "").replace(/\/$/, "")}${imagemUrl}`;
}

export async function listarAnuncios(espaco: EspacoAnuncio): Promise<Anuncio[]> {
  const response = await api.get<{ anuncios: Anuncio[] }>("/anuncios", { params: { espaco } });
  return response.data.anuncios;
}

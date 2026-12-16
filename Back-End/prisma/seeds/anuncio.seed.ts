import { EspacoAnuncio, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Anunciantes fictícios, artes desenhadas aqui (fontes em SVG ao lado dos PNG). O destino é o
 * example.com, que a RFC 2606 reserva para exemplos.
 *
 * Um anúncio real entra pelo mesmo caminho: o arquivo vai para `public/anuncios/` e a linha é
 * cadastrada à mão — não há tela de administração.
 *
 * ESPECIFICAÇÃO DO BANNER: 1200 x 375 px (3,2:1), PNG ou JPG. O canto superior esquerdo, 340 x 64,
 * fica reservado ao selo "PATROCINADO" que o aplicativo desenha por cima; arte que ocupar essa
 * área aparece coberta.
 */
export const ANUNCIOS_DE_DEMONSTRACAO = [
  {
    espaco: EspacoAnuncio.HOME_RODAPE,
    anunciante: 'Posto Exemplo',
    imagemUrl: '/static/anuncios/posto-exemplo.png',
    textoAlternativo:
      'Posto Exemplo: diesel S-10, borracharia, banho quente e estacionamento na BR-153, km 42.',
    destinoUrl: 'https://example.com',
    ordem: 1,
  },
  {
    espaco: EspacoAnuncio.HOME_RODAPE,
    anunciante: 'Oficina Modelo',
    imagemUrl: '/static/anuncios/oficina-modelo.png',
    textoAlternativo:
      'Oficina Modelo: freios e suspensão com hora marcada, carreta pronta no mesmo dia.',
    destinoUrl: 'https://example.com',
    ordem: 2,
  },
  {
    espaco: EspacoAnuncio.FRETE_RESULTADO,
    anunciante: 'Seguradora Exemplo',
    imagemUrl: '/static/anuncios/seguradora-exemplo.png',
    textoAlternativo:
      'Seguradora Exemplo: cotação de seguro de carga antes de fechar o frete, pelo celular.',
    destinoUrl: 'https://example.com',
    ordem: 1,
  },
];

/** Idempotente: a chave é o par espaço + anunciante, então rodar de novo apenas atualiza a arte. */
export async function seedAnuncios(db = prisma) {
  for (const anuncio of ANUNCIOS_DE_DEMONSTRACAO) {
    await db.anuncio.upsert({
      where: {
        espaco_anunciante: { espaco: anuncio.espaco, anunciante: anuncio.anunciante },
      },
      create: anuncio,
      update: {
        imagemUrl: anuncio.imagemUrl,
        textoAlternativo: anuncio.textoAlternativo,
        destinoUrl: anuncio.destinoUrl,
        ordem: anuncio.ordem,
        ativo: true,
      },
    });
  }

  console.log(
    `✅ ${ANUNCIOS_DE_DEMONSTRACAO.length} anúncios de demonstração publicados (anunciantes fictícios).`,
  );
}

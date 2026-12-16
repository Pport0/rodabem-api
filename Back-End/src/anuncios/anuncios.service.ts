import { Injectable } from '@nestjs/common';
import { EspacoAnuncio } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnunciosService {
  constructor(private prisma: PrismaService) {}

  // O userId só serve ao filtro de Premium da RNE-14. Nada mais do titular entra na escolha: dois
  // não Premium recebem a mesma lista.
  async listar(userId: number, espaco: EspacoAnuncio) {
    const titular = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { premium: true },
    });

    if (titular?.premium) return { anuncios: [] };

    const agora = new Date();

    const anuncios = await this.prisma.anuncio.findMany({
      where: {
        espaco,
        ativo: true,
        // Vigência em aberto é anúncio sem prazo, não anúncio fora do ar.
        AND: [
          { OR: [{ vigenciaInicio: null }, { vigenciaInicio: { lte: agora } }] },
          { OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: agora } }] },
        ],
      },
      orderBy: [{ ordem: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        anunciante: true,
        imagemUrl: true,
        textoAlternativo: true,
        destinoUrl: true,
      },
    });

    return { anuncios };
  }
}

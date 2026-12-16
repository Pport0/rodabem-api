import { IsEnum } from 'class-validator';
import { EspacoAnuncio } from '@prisma/client';

export class ListarAnunciosDto {
  @IsEnum(EspacoAnuncio, {
    message: `espaco deve ser um destes: ${Object.values(EspacoAnuncio).join(', ')}`,
  })
  espaco: EspacoAnuncio;
}

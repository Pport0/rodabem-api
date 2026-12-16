import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AnunciosService } from './anuncios.service';
import { ListarAnunciosDto } from './listar-anuncios.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('anuncios')
export class AnunciosController {
  constructor(private anunciosService: AnunciosService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  listar(@Req() req, @Query() query: ListarAnunciosDto) {
    return this.anunciosService.listar(req.user.userId, query.espaco);
  }
}

import { Controller, Post, Body, UseGuards, Req, BadRequestException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  ConcluirRecuperacaoDto,
  SolicitarRecuperacaoDto,
} from './dto/recuperacao-senha.dto';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from './jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  login(@Body() data: LoginDto) {
    return this.authService.login(data);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@Req() req) {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      throw new BadRequestException('Token ausente no header de autorização.');
    }

    return this.authService.logout(token);
  }

  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @Post('forgot-password')
  forgotPassword(@Body() dto: SolicitarRecuperacaoDto) {
    return this.authService.solicitarRecuperacaoSenha(dto.email);
  }

  
  @Post('reset-password')
  resetPassword(@Body() dto: ConcluirRecuperacaoDto) {
    return this.authService.concluirRecuperacaoSenha(
      dto.email,
      dto.codigo,
      dto.novaSenha,
    );
  }
}
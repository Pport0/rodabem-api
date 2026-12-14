import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class SolicitarRecuperacaoDto {
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email: string;
}

export class ConcluirRecuperacaoDto {
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o código recebido por e-mail.' })
  codigo: string;

  @IsString()
  @MinLength(6, { message: 'A nova senha deve ter no mínimo 6 caracteres.' })
  novaSenha: string;
}

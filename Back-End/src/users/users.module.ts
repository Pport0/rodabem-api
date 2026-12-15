import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { CryptoModule } from '../crypto/crypto.module';
import { TermosModule } from '../termos/termos.module';
import { CloudinaryService } from '../caminhao/scan/cloudinary.service';
import { MailModule } from '../common/mail/mail.module';
import { ExportacaoService } from './exportacao.service';

@Module({
  imports: [PrismaModule, CryptoModule, TermosModule, MailModule],
  controllers: [UsersController],
  providers: [UsersService, CloudinaryService, ExportacaoService],
  exports: [UsersService],
})
export class UsersModule {}
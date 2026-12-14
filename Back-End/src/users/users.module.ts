import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { CryptoModule } from '../crypto/crypto.module';
import { TermosModule } from '../termos/termos.module';
import { CloudinaryService } from '../caminhao/scan/cloudinary.service';

@Module({
  imports: [PrismaModule, CryptoModule, TermosModule],
  controllers: [UsersController],
  providers: [UsersService, CloudinaryService],
  exports: [UsersService],
})
export class UsersModule {}
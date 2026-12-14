import { Injectable, Logger } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    cloudinary.config({
      cloud_name: this.configService.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.configService.get<string>('CLOUDINARY_API_KEY'),
      api_secret: this.configService.get<string>('CLOUDINARY_API_SECRET'),
    });
  }

  // O dono e gravado junto com o envio: e esse registro que autoriza o publicId a ser usado
  // depois, no cadastro do documento. Enviar sem registrar deixaria o arquivo inutilizavel.
  async uploadFile(
    buffer: Buffer,
    originalname: string,
    userId: number,
  ): Promise<{ publicId: string }> {
    const { publicId } = await this.enviarParaCloudinary(buffer);

    try {
      await this.prisma.arquivoEnviado.create({ data: { publicId, userId } });
    } catch (err: unknown) {
      await this.deleteFile(publicId).catch(() => undefined);
      this.logger.error(
        'Nao foi possivel registrar o dono do arquivo: ' +
          (err instanceof Error ? err.message : 'erro desconhecido'),
      );
      throw err;
    }

    return { publicId };
  }

  private enviarParaCloudinary(buffer: Buffer): Promise<{ publicId: string }> {
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: 'rodabem/documentos-caminhao',
            resource_type: 'auto',
            type: 'authenticated',
            // Nome sorteado: o anterior era data mais nome do arquivo, que repetia na URL
            // assinada o horario do envio e o nome original escolhido pelo usuario.
            public_id: randomUUID(),
            timeout: 120000,
          },
          (error, result) => {
            if (error) return reject(error);
            if (!result) return reject(new Error('Upload sem resultado'));
            resolve({ publicId: result.public_id });
          },
        )
        .end(buffer);
    });
  }

  async getSignedUrl(publicId: string, expiresInSeconds = 300): Promise<string> {
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
    return cloudinary.utils.private_download_url(publicId, '', {
      resource_type: 'auto',
      type: 'authenticated',
      expires_at: expiresAt,
    });
  }

  async deleteFile(publicId: string): Promise<void> {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: 'auto',
      type: 'authenticated',
    });
    await this.prisma.arquivoEnviado.deleteMany({ where: { publicId } });
  }
}

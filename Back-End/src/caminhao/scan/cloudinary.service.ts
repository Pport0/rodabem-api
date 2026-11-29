import { Injectable } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CloudinaryService {
  constructor(private configService: ConfigService) {
    cloudinary.config({
      cloud_name: this.configService.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.configService.get<string>('CLOUDINARY_API_KEY'),
      api_secret: this.configService.get<string>('CLOUDINARY_API_SECRET'),
    });
  }

  uploadFile(
    buffer: Buffer,
    originalname: string,
  ): Promise<{ publicId: string }> {
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: 'rodabem/documentos-caminhao',
            resource_type: 'auto',
            type: 'authenticated',
            public_id: `${Date.now()}-${originalname.replace(/\s/g, '_')}`,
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
  }
}
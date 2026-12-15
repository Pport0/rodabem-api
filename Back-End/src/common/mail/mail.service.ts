import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';

export interface AnexoEmail {
  filename: string;
  content: string | Buffer;
  contentType: string;
}

@Injectable()
export class MailService {
  private readonly transporter: Transporter;

  constructor(private configService: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: Number(this.configService.get<string>('SMTP_PORT') ?? 587),
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASS'),
      },
      connectionTimeout: 10_000,
      greetingTimeout: 5_000,
      socketTimeout: 15_000,
    });
  }

  async enviar(mensagem: {
    to: string;
    subject: string;
    html: string;
    attachments?: AnexoEmail[];
  }) {
    await this.transporter.sendMail({
      from: `"RodaBem" <${this.configService.get<string>('SMTP_USER')}>`,
      ...mensagem,
    });
  }
}

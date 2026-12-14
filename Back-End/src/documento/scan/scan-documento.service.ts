import { Injectable, BadRequestException } from '@nestjs/common';
import { CloudinaryService } from '../../caminhao/scan/cloudinary.service';
import * as Tesseract from 'tesseract.js';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { fromBuffer } from 'pdf2pic';
import { fileTypeFromBuffer } from 'file-type';

const FORMATOS_ACEITOS = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
const TAMANHO_MAXIMO = 12 * 1024 * 1024;

@Injectable()
export class ScanDocumentoService {
  constructor(
    private cloudinaryService: CloudinaryService,
  ) {}

  async processarDocumento(userId: number, file: any) {
    // ponto 2 — guarda arquivo ausente antes de qualquer acesso a file.buffer
    if (!file) {
      throw new BadRequestException('Nenhum arquivo enviado.');
    }

    if (!file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Arquivo vazio não é permitido.');
    }

    const tipoReal = await fileTypeFromBuffer(file.buffer);
    const mimetypeReal = tipoReal?.mime ?? null;

    if (!mimetypeReal || !FORMATOS_ACEITOS.includes(mimetypeReal)) {
      throw new BadRequestException(
        'Envie o documento em um formato compatível. Formatos aceitos: PDF, JPG, JPEG, PNG.',
      );
    }

    if (file.size > TAMANHO_MAXIMO) {
      throw new BadRequestException(
        'Arquivo muito grande. O tamanho máximo permitido é 12MB.',
      );
    }

    let publicId: string;
    try {
      const resultado = await this.cloudinaryService.uploadFile(
        file.buffer,
        file.originalname,
        userId,
      );
      publicId = resultado.publicId;
    } catch {
      throw new BadRequestException(
        'Não foi possível enviar o arquivo. Tente novamente.',
      );
    }

    const dadosExtraidos = await this.extrairDadosComOCR(file.buffer, mimetypeReal);

    const camposObrigatoriosFaltando: string[] = [];
    if (!dadosExtraidos.nome) camposObrigatoriosFaltando.push('nome');
    if (!dadosExtraidos.numero) camposObrigatoriosFaltando.push('numero');
    if (!dadosExtraidos.dataEmissao) camposObrigatoriosFaltando.push('dataEmissao');
    if (!dadosExtraidos.dataVencimento) camposObrigatoriosFaltando.push('dataVencimento');

    const totalCampos = Object.values(dadosExtraidos).filter(Boolean).length;
    let confianca: 'alta' | 'media' | 'baixa' = 'baixa';
    if (totalCampos >= 4) confianca = 'alta';
    else if (totalCampos >= 2) confianca = 'media';

    return {
      publicId,
      dadosExtraidos,
      camposObrigatoriosFaltando,
      confianca,
      mensagem:
        camposObrigatoriosFaltando.length > 0
          ? `Extração concluída. Preencha manualmente: ${camposObrigatoriosFaltando.join(', ')}.`
          : 'Dados extraídos com sucesso. Revise antes de confirmar o cadastro.',
    };
  }

  private async extrairDadosComOCR(buffer: Buffer, mimetype: string) {
    const tempPath = path.join(os.tmpdir(), `ocr-${Date.now()}`);
    let worker;

    let imagePath: string | null = null;

    try {
      if (mimetype === 'application/pdf') {
        const convert = fromBuffer(buffer, {
          density: 200,
          saveFilename: path.basename(tempPath),
          savePath: os.tmpdir(),
          format: 'jpg',
          width: 2480,
          height: 3508,
        });

        const result = await convert(1);
        imagePath = result.path;
      } else {
        imagePath = `${tempPath}.jpg`;
        fs.writeFileSync(imagePath, buffer);
      }

      worker = await Tesseract.createWorker('por');
      const { data: { text } } = await worker.recognize(imagePath);
      await worker.terminate();

      if (!text) return this.camposVazios();

      return this.interpretarTexto(text);
    } catch (error: any) {
      console.error('Tesseract error:', error?.message);
      if (worker) await worker.terminate().catch(() => {});
      return this.camposVazios();
    } finally {
      for (const caminho of [imagePath, `${tempPath}.jpg`]) {
        if (caminho && fs.existsSync(caminho)) {
          try {
            fs.unlinkSync(caminho);
          } catch {
            // arquivo temporario ja removido
          }
        }
      }
    }
  }

  private interpretarTexto(texto: string) {
    const nome = this.detectarNomeDocumento(texto);
    const numero = this.detectarNumero(texto, nome);
    const datas = this.detectarDatas(texto);

    return {
      nome,
      numero,
      dataEmissao: datas.emissao,
      dataVencimento: datas.vencimento,
      observacao: null,
    };
  }

  private detectarNomeDocumento(texto: string): string | null {
    const upper = texto.toUpperCase();
    if (upper.includes('HABILITAÇÃO') || upper.includes('CNH') || upper.includes('CARTEIRA NACIONAL')) return 'CNH';
    if (upper.includes('CRLV') || upper.includes('LICENCIAMENTO')) return 'CRLV';
    if (upper.includes('CRV') || upper.includes('CERTIFICADO DE REGISTRO')) return 'CRV';
    if (upper.includes('IDENTIDADE') || upper.includes('R.G') || upper.includes('RG')) return 'RG';
    if (upper.includes('CPF') || upper.includes('CADASTRO DE PESSOA')) return 'CPF';
    return null;
  }

  private detectarNumero(texto: string, tipoDoc: string | null): string | null {
    if (tipoDoc === 'CNH') {
      const match = texto.match(/\b\d{11}\b/);
      if (match) return match[0];
    }

    if (tipoDoc === 'CRLV' || tipoDoc === 'CRV') {
      const renavamMatch = texto.match(/RENAVAM[:\s]*(\d[\d\s]{8,12}\d)/i);
      if (renavamMatch) return renavamMatch[1].replace(/\s/g, '');
    }

    const match = texto.match(/\b\d{7,15}\b/);
    return match ? match[0] : null;
  }

  private detectarDatas(texto: string): { emissao: string | null; vencimento: string | null } {
    const cnhMatch = texto.match(
      /4a\s*DATA\s*EMISS[ÃA]O[\s\S]{0,50}?4b\s*VALIDADE[\s\S]{0,30}?(\d{2})[\/\-](\d{2})[\/\-](\d{4})[\s\S]{0,10}?(\d{2})[\/\-](\d{2})[\/\-](\d{4})/i,
    );

    if (cnhMatch) {
      const [, d1, m1, a1, d2, m2, a2] = cnhMatch;
      return {
        emissao: `${a1}-${m1}-${d1}`,
        vencimento: `${a2}-${m2}-${d2}`,
      };
    }

    const vencimentoMatch = texto.match(
      /(?:validade|vencimento|válido\s*até|val\.)[:\s]*(\d{2})[\/\-](\d{2})[\/\-](\d{4})/i,
    );

    const emissaoMatch = texto.match(
      /(?:emiss[aã]o|expedição)[:\s]*(\d{2})[\/\-](\d{2})[\/\-](\d{4})/i,
    );

    const regexData = /\b(\d{2})[\/\-](\d{2})[\/\-](\d{4})\b/g;
    const todasDatas: string[] = [];
    let match;

    while ((match = regexData.exec(texto)) !== null) {
      const [, dia, mes, ano] = match;
      if (parseInt(ano) >= 2000) {
        todasDatas.push(`${ano}-${mes}-${dia}`);
      }
    }

    const emissao = emissaoMatch
      ? `${emissaoMatch[3]}-${emissaoMatch[2]}-${emissaoMatch[1]}`
      : todasDatas[1] ?? null;

    const vencimento = vencimentoMatch
      ? `${vencimentoMatch[3]}-${vencimentoMatch[2]}-${vencimentoMatch[1]}`
      : todasDatas[2] ?? todasDatas[todasDatas.length - 1] ?? null;

    return { emissao, vencimento };
  }

  private camposVazios() {
    return {
      nome: null,
      numero: null,
      dataEmissao: null,
      dataVencimento: null,
      observacao: null,
    };
  }
}
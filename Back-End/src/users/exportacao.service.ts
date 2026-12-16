import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import * as archiver from 'archiver';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../crypto/crypto.service';
import { MailService } from '../common/mail/mail.service';

interface ArquivoDoPacote {
  nome: string;
  conteudo: string;
}

const FUSO = 'America/Sao_Paulo';

// Os mesmos nomes que as telas exibem, para a planilha falar a lingua do aplicativo em vez da do
// banco. Valor fora do mapa sai como veio: enum novo aparece como codigo, nunca como celula vazia.
export const COMBUSTIVEL: Record<string, string> = {
  DIESEL_S10: 'Diesel S10',
  DIESEL_S500: 'Diesel S500',
  ARLA_32: 'Arla 32',
};

export const CARGA: Record<string, string> = {
  GERAL: 'Geral',
  GRANEL_SOLIDO: 'Granel sólido',
  GRANEL_LIQUIDO: 'Granel líquido',
  FRIGORIFICADA: 'Frigorificada ou aquecida',
  CONTEINER: 'Conteinerizada',
  NEOGRANEL: 'Neogranel',
  GRANEL_PRESSURIZADO: 'Granel pressurizada',
  PERIGOSA_GERAL: 'Perigosa geral',
  PERIGOSA_GRANEL_SOLIDO: 'Perigosa granel sólido',
  PERIGOSA_GRANEL_LIQUIDO: 'Perigosa granel líquido',
  PERIGOSA_FRIGORIFICADA: 'Perigosa frigorificada',
  PERIGOSA_CONTEINERIZADA: 'Perigosa conteinerizada',
};

export const TIPO_LANCAMENTO: Record<string, string> = {
  RECEITA: 'Receita',
  DESPESA: 'Despesa',
};

export const CATEGORIA_LANCAMENTO: Record<string, string> = {
  FRETE: 'Frete',
  PEDAGIO: 'Pedágio',
  MANUTENCAO: 'Manutenção',
  ALIMENTACAO: 'Alimentação',
  PERNOITE: 'Pernoite',
  OUTROS: 'Outros',
};

function rotulo(mapa: Record<string, string>, valor: string) {
  return mapa[valor] ?? valor;
}

// Data escolhida pelo usuario — emissao, vencimento, dia do lancamento — e gravada como meia-noite
// em UTC. Converter para o fuso de Brasilia jogaria o dia anterior as 21h, entao aqui a leitura e
// em UTC mesmo. Marcacao feita pelo sistema vai pelo caminho de baixo, com hora e no fuso local.
function diaEscolhido(valor: Date | null | undefined) {
  if (!valor) return '';
  return valor.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

function momentoRegistrado(valor: Date | null | undefined) {
  if (!valor) return '';
  return valor
    .toLocaleString('pt-BR', {
      timeZone: FUSO,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(',', '');
}

function numero(valor: number | null | undefined, casas = 2) {
  if (valor === null || valor === undefined) return '';
  return valor.toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

function simOuNao(valor: boolean | null | undefined) {
  if (valor === null || valor === undefined) return '';
  return valor ? 'Sim' : 'Não';
}

// Separador ponto e virgula e BOM no inicio: e o que faz o Excel em portugues abrir o arquivo em
// colunas e com acento. Sem o BOM, "Goiânia" chega como "GoiÃ¢nia".
function csv(cabecalho: string[], linhas: (string | number | null | undefined)[][]) {
  const celula = (valor: string | number | null | undefined) => {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };

  const corpo = [cabecalho, ...linhas]
    .map((linha) => linha.map(celula).join(';'))
    .join('\r\n');

  return `﻿${corpo}\r\n`;
}

@Injectable()
export class ExportacaoService {
  private readonly logger = new Logger(ExportacaoService.name);

  constructor(
    private prisma: PrismaService,
    private cryptoService: CryptoService,
    private mailService: MailService,
  ) {}

  // Direito de portabilidade: item 12.1.d do termo e art. 18 V da LGPD. O titular recebe os
  // proprios dados num formato que outro servico consiga ler, sem depender de pedido por e-mail
  // ao encarregado.
  async montar(userId: number): Promise<{ email: string; nome: string; arquivos: ArquivoDoPacote[] }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        nome: true,
        email: true,
        telefone: true,
        cpfEncrypted: true,
        diasAlertaVencimento: true,
        premium: true,
        createdAt: true,
      },
    });

    if (!user) throw new NotFoundException('Usuário não encontrado');

    const [caminhao, documentos, abastecimentos, simulacoes, lancamentos, aceites] =
      await Promise.all([
        this.prisma.caminhao.findUnique({ where: { userId } }),
        this.prisma.documento.findMany({
          where: { userId },
          orderBy: { id: 'asc' },
          include: { caminhao: { select: { placa: true } } },
        }),
        this.prisma.abastecimento.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
        this.prisma.simulacaoFrete.findMany({
          where: { userId },
          orderBy: { id: 'asc' },
          include: { versaoAntt: { select: { resolucao: true } } },
        }),
        this.prisma.lancamento.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
        this.prisma.aceiteTermo.findMany({
          where: { userId },
          orderBy: { id: 'asc' },
          select: { aceitoEm: true, termo: { select: { versao: true, publicadoEm: true } } },
        }),
      ]);

    const arquivos: ArquivoDoPacote[] = [
      {
        nome: 'leia-me.txt',
        conteudo: this.leiaMe(momentoRegistrado(new Date())),
      },
      {
        nome: 'cadastro.csv',
        conteudo: csv(
          ['Nome', 'CPF', 'E-mail', 'Telefone', 'Cadastrado em', 'Antecedência dos alertas (dias)', 'Plano'],
          [[
            user.nome,
            this.cryptoService.decrypt(user.cpfEncrypted),
            user.email,
            user.telefone,
            momentoRegistrado(user.createdAt),
            user.diasAlertaVencimento,
            user.premium ? 'Premium' : 'Gratuito',
          ]],
        ),
      },
      {
        nome: 'caminhao.csv',
        conteudo: csv(
          ['Placa', 'Modelo', 'Renavam', 'CRV', 'Marca', 'Espécie/Tipo', 'Chassi', 'Cor',
            'Ano de fabricação', 'Eixos', 'Cadastrado em'],
          caminhao
            ? [[caminhao.placa, caminhao.modelo, caminhao.renavam, caminhao.crv, caminhao.marca,
              caminhao.especieTipo, caminhao.chassi, caminhao.cor, caminhao.anoFabricacao,
              caminhao.numeroEixos, momentoRegistrado(caminhao.createdAt)]]
            : [],
        ),
      },
      {
        nome: 'documentos.csv',
        conteudo: csv(
          ['Nome', 'Número', 'Emissão', 'Vencimento', 'Do veículo (placa)', 'Observação',
            'Link do arquivo', 'Cadastrado em'],
          documentos.map((documento) => [
            documento.nome,
            documento.numero,
            diaEscolhido(documento.dataEmissao),
            diaEscolhido(documento.dataVencimento),
            documento.caminhao?.placa ?? '',
            documento.observacao,
            documento.arquivoUrl,
            momentoRegistrado(documento.createdAt),
          ]),
        ),
      },
      {
        nome: 'abastecimentos.csv',
        conteudo: csv(
          ['Data', 'Combustível', 'Litros', 'Preço por litro (R$)', 'Valor total (R$)',
            'Quilometragem', 'Posto', 'Local informado', 'Latitude', 'Longitude', 'Observação',
            'Link da imagem'],
          abastecimentos.map((abastecimento) => [
            momentoRegistrado(abastecimento.dataAbastecimento),
            rotulo(COMBUSTIVEL, abastecimento.tipoCombustivel),
            numero(abastecimento.totalLitros, 3),
            numero(abastecimento.precoPorLitro, 3),
            numero(abastecimento.valorTotal),
            abastecimento.quilometragem,
            abastecimento.postoIdentificado,
            abastecimento.localDescricao,
            numero(abastecimento.latitude, 6),
            numero(abastecimento.longitude, 6),
            abastecimento.observacao,
            abastecimento.imagemUrl,
          ]),
        ),
      },
      {
        nome: 'simulacoes-frete.csv',
        conteudo: csv(
          ['Data', 'Origem', 'Destino', 'Distância (km)', 'Tipo de carga', 'Retorno vazio',
            'Alto desempenho', 'Consumo (km/L)', 'Preço do combustível (R$)', 'Litros',
            'Custo do combustível (R$)', 'Pedágios estimados (R$)', 'Piso mínimo ANTT (R$)',
            'Líquido estimado (R$)', 'Lucro desejado (%)', 'Valor sugerido (R$)',
            'Resolução ANTT aplicada'],
          simulacoes.map((simulacao) => [
            momentoRegistrado(simulacao.createdAt),
            simulacao.origem,
            simulacao.destino,
            numero(simulacao.distanciaKm, 1),
            rotulo(CARGA, simulacao.tipoCarga),
            simOuNao(simulacao.retornoVazio),
            simOuNao(simulacao.altoDesempenho),
            numero(simulacao.consumoMedioKmL),
            numero(simulacao.precoCombustivel, 3),
            numero(simulacao.litrosNecessarios),
            numero(simulacao.custoCombustivel),
            numero(simulacao.pedagiosEstimados),
            numero(simulacao.valorMinimoAntt),
            numero(simulacao.valorLiquidoEstimado),
            numero(simulacao.percentualLucroDesejado, 0),
            numero(simulacao.valorSugerido),
            simulacao.versaoAntt.resolucao,
          ]),
        ),
      },
      {
        nome: 'lancamentos.csv',
        conteudo: csv(
          ['Data', 'Tipo', 'Categoria', 'Valor (R$)', 'Descrição', 'Registrado em'],
          lancamentos.map((lancamento) => [
            diaEscolhido(lancamento.data),
            rotulo(TIPO_LANCAMENTO, lancamento.tipo),
            rotulo(CATEGORIA_LANCAMENTO, lancamento.categoria),
            numero(Number(lancamento.valor)),
            lancamento.descricao,
            momentoRegistrado(lancamento.createdAt),
          ]),
        ),
      },
      {
        nome: 'termos-aceitos.csv',
        conteudo: csv(
          ['Versão', 'Publicado em', 'Aceito em'],
          aceites.map((aceite) => [
            aceite.termo.versao,
            momentoRegistrado(aceite.termo.publicadoEm),
            momentoRegistrado(aceite.aceitoEm),
          ]),
        ),
      },
    ];

    return { email: user.email, nome: user.nome, arquivos };
  }

  async compactar(arquivos: ArquivoDoPacote[]): Promise<Buffer> {
    const pacote = archiver('zip', { zlib: { level: 9 } });
    const pedacos: Buffer[] = [];

    pacote.on('data', (pedaco: Buffer) => pedacos.push(pedaco));

    const pronto = new Promise<Buffer>((resolve, reject) => {
      pacote.on('error', reject);
      pacote.on('end', () => resolve(Buffer.concat(pedacos)));
    });

    for (const arquivo of arquivos) {
      pacote.append(arquivo.conteudo, { name: arquivo.nome });
    }
    await pacote.finalize();

    return pronto;
  }

  async enviarPorEmail(userId: number) {
    const { email, nome, arquivos } = await this.montar(userId);
    const dia = new Date().toISOString().slice(0, 10);
    const pacote = await this.compactar(arquivos);

    try {
      await this.mailService.enviar({
        to: email,
        subject: 'Cópia dos seus dados no RodaBem',
        html: `
          <p>Olá, ${nome}!</p>
          <p>Em anexo está a cópia dos seus dados do RodaBem, para você guardar ou levar a outro serviço.</p>
          <p>O arquivo <strong>rodabem-dados-${dia}.zip</strong> traz uma planilha para cada conjunto: seu cadastro, o caminhão, os documentos, os abastecimentos, as simulações de frete, os lançamentos financeiros e os termos que você aceitou. Todas abrem no Excel e no Google Sheets.</p>
          <p>Os arquivos que você enviou nos documentos não vão dentro do pacote: a planilha <strong>documentos.csv</strong> traz o link de cada um. Baixe os que quiser guardar antes de excluir a conta, porque a exclusão apaga esses arquivos.</p>
          <p>Se você não pediu esta cópia, troque sua senha e fale com a gente.</p>
        `,
        attachments: [
          {
            filename: `rodabem-dados-${dia}.zip`,
            content: pacote,
            contentType: 'application/zip',
          },
        ],
      });
    } catch (err: unknown) {
      this.logger.error(
        'Falha ao enviar a exportacao de dados do usuario ' +
          userId +
          ': ' +
          (err instanceof Error ? err.message : 'erro desconhecido'),
      );
      throw new ServiceUnavailableException(
        'Não foi possível enviar o e-mail com seus dados agora. Tente novamente em alguns minutos.',
      );
    }

    return { message: `Enviamos a cópia dos seus dados para ${email}.` };
  }

  private leiaMe(geradoEm: string) {
    return [
      'CÓPIA DOS SEUS DADOS DO RODABEM',
      '',
      `Gerada em ${geradoEm}, a seu pedido, pela tela de perfil do aplicativo.`,
      '',
      'Cada arquivo .csv abre no Excel, no Google Sheets e em qualquer planilha.',
      'Os números usam vírgula decimal e as datas o formato dia/mês/ano.',
      '',
      'cadastro.csv ............. seus dados de conta',
      'caminhao.csv ............. o veículo vinculado à conta',
      'documentos.csv ........... documentos cadastrados e o link do arquivo de cada um',
      'abastecimentos.csv ....... cada abastecimento registrado',
      'simulacoes-frete.csv ..... cada simulação de frete, com o piso da ANTT aplicado',
      'lancamentos.csv .......... receitas e despesas lançadas',
      'termos-aceitos.csv ....... versões do Termo de Uso que você aceitou, e quando',
      '',
      'Arquivo vazio quer dizer que não há registro daquele tipo nesta conta.',
      '',
      'Os arquivos enviados nos documentos não estão neste pacote, só o endereço de cada um,',
      'na coluna "Link do arquivo". Excluir a conta apaga esses arquivos.',
      '',
      'Dúvidas sobre seus dados: consulte o Termo de Uso no aplicativo, item 12.',
    ].join('\r\n');
  }
}

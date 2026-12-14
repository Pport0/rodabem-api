import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';

const LIMITE_EM_MB = 12;

// O multer corta o envio assim que passa do limite, antes de o arquivo inteiro chegar na memoria.
// A excecao que ele levanta sai em ingles; aqui ela vira a mesma mensagem que os servicos de scan
// usam, para o usuario ler sempre a mesma coisa.
@Catch(PayloadTooLargeException)
export class ArquivoGrandeFilter implements ExceptionFilter {
  catch(exception: PayloadTooLargeException, host: ArgumentsHost) {
    const contexto = host.switchToHttp();
    const requisicao = contexto.getRequest();
    const resposta = contexto.getResponse();

    const tipo = String(requisicao?.headers?.['content-type'] ?? '');
    const ehEnvioDeArquivo = tipo.includes('multipart/form-data');

    const erro = ehEnvioDeArquivo
      ? new BadRequestException(
          `Arquivo muito grande. O tamanho máximo permitido é ${LIMITE_EM_MB}MB.`,
        )
      : exception;

    resposta.status(erro.getStatus()).json(erro.getResponse());
  }
}

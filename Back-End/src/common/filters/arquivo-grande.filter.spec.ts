import { PayloadTooLargeException } from '@nestjs/common';
import { ArquivoGrandeFilter } from './arquivo-grande.filter';

// O ramo de corpo nao-multipart nao e alcancavel pelo HTTP: corpo JSON grande demais e barrado
// pelo body-parser, que nao levanta PayloadTooLargeException, entao o filtro nem e chamado. Testar
// pela interface publica afirmaria o comportamento do Nest, nao o deste filtro.
describe('ArquivoGrandeFilter', () => {
  const filtro = new ArquivoGrandeFilter();

  const hospedeiro = (contentType?: string) => {
    const resposta = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const host = {
      switchToHttp: () => ({
        getRequest: () => (contentType ? { headers: { 'content-type': contentType } } : {}),
        getResponse: () => resposta,
      }),
    };
    return { host: host as never, resposta };
  };

  it('deve explicar o limite em megabytes quando o envio e de arquivo', () => {
    const { host, resposta } = hospedeiro('multipart/form-data; boundary=xyz');

    filtro.catch(new PayloadTooLargeException(), host);

    expect(resposta.status).toHaveBeenCalledWith(400);
    const corpo = resposta.json.mock.calls[0][0];
    expect(corpo.message).toBe('Arquivo muito grande. O tamanho máximo permitido é 12MB.');
  });

  it('deve manter o erro original quando o corpo grande nao e envio de arquivo', () => {
    const { host, resposta } = hospedeiro('application/json');

    filtro.catch(new PayloadTooLargeException(), host);

    expect(resposta.status).toHaveBeenCalledWith(413);
    expect(JSON.stringify(resposta.json.mock.calls[0][0])).not.toContain('Arquivo muito grande');
  });

  it('deve manter o erro original quando a requisicao nao informa o tipo do corpo', () => {
    const { host, resposta } = hospedeiro();

    filtro.catch(new PayloadTooLargeException(), host);

    expect(resposta.status).toHaveBeenCalledWith(413);
  });
});

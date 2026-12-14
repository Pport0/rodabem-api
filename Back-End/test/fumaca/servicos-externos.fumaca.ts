import { ConfigService } from '@nestjs/config';

import { PostosProximosService, MENSAGEM_FALHA } from '../../src/abastecimento/postos/postos-proximos.service';
import { OrsService } from '../../src/frete/ors.service';

const chave = process.env.ORS_API_KEY ?? '';
const configService = { get: () => chave } as unknown as ConfigService;

describe('Servicos externos de rota', () => {
  beforeAll(() => {
    if (!chave || chave === 'your-ors-api-key-here') {
      throw new Error(
        'Defina ORS_API_KEY no ambiente para rodar a fumaca: ORS_API_KEY=$(grep ^ORS_API_KEY= .env | cut -d= -f2-) npx jest --config test/jest-fumaca.json',
      );
    }
  });

  it('deve calcular a rota entre duas cidades brasileiras', async () => {
    const rota = await new OrsService(configService).calcularRota('Goiania, GO', 'Brasilia, DF');

    expect(rota.distanciaKm).toBeGreaterThan(0);
    expect(rota.duracaoMinutos).toBeGreaterThan(0);
  });

  it('deve responder a busca de postos proximos sem erro de integracao', async () => {
    const resultado = await new PostosProximosService(configService).buscar(-16.6799, -49.2643);

    expect(resultado.mensagem).not.toBe(MENSAGEM_FALHA);
    expect(Array.isArray(resultado.postos)).toBe(true);
  });
});

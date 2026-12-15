import {
  CategoriaLancamento,
  TipoCarga,
  TipoCombustivel,
  TipoLancamento,
} from '@prisma/client';
import {
  CARGA,
  CATEGORIA_LANCAMENTO,
  COMBUSTIVEL,
  TIPO_LANCAMENTO,
} from './exportacao.service';

// A planilha da exportacao promete o nome que as telas exibem. Valor de enum sem rotulo sai como
// codigo do banco, e o e2e so exercita os poucos valores que ele cria: um tipo de carga novo
// passaria batido e chegaria ao titular como "PERIGOSA_GRANEL_SOLIDO". Varrer o enum inteiro aqui
// e a unica forma barata de cobrir todos os valores.
describe('Rotulos da exportacao de dados', () => {
  it.each([
    ['combustível', TipoCombustivel, COMBUSTIVEL],
    ['tipo de carga', TipoCarga, CARGA],
    ['tipo de lançamento', TipoLancamento, TIPO_LANCAMENTO],
    ['categoria de lançamento', CategoriaLancamento, CATEGORIA_LANCAMENTO],
  ])('deve ter nome de tela para todo %s que o sistema aceita', (_, enumerado, mapa) => {
    const semRotulo = Object.values(enumerado).filter((valor) => !mapa[valor]);

    expect(semRotulo).toEqual([]);
  });

  it('nao deve ter rotulo para valor que o sistema nao aceita mais', () => {
    const aceitos = [
      ...Object.values(TipoCombustivel),
      ...Object.values(TipoCarga),
      ...Object.values(TipoLancamento),
      ...Object.values(CategoriaLancamento),
    ];

    const orfaos = [COMBUSTIVEL, CARGA, TIPO_LANCAMENTO, CATEGORIA_LANCAMENTO]
      .flatMap((mapa) => Object.keys(mapa))
      .filter((chave) => !aceitos.includes(chave as never));

    expect(orfaos).toEqual([]);
  });
});

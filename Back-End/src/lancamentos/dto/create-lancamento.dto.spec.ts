import {
  CategoriaLancamento,
  TipoLancamento,
  validarCategoriaParaTipo,
} from './create-lancamento.dto';

describe('Categorias validas por tipo de lancamento', () => {
  const todas = Object.values(CategoriaLancamento);

  const recebeDinheiro: CategoriaLancamento[] = [
    CategoriaLancamento.FRETE,
    CategoriaLancamento.OUTROS,
  ];

  const gastaDinheiro: CategoriaLancamento[] = [
    CategoriaLancamento.PEDAGIO,
    CategoriaLancamento.MANUTENCAO,
    CategoriaLancamento.ALIMENTACAO,
    CategoriaLancamento.PERNOITE,
    CategoriaLancamento.OUTROS,
  ];

  it.each(todas)('receita com %s', (categoria) => {
    expect(validarCategoriaParaTipo(TipoLancamento.RECEITA, categoria)).toBe(
      recebeDinheiro.includes(categoria),
    );
  });

  it.each(todas)('despesa com %s', (categoria) => {
    expect(validarCategoriaParaTipo(TipoLancamento.DESPESA, categoria)).toBe(
      gastaDinheiro.includes(categoria),
    );
  });

  it('deve aceitar outros nos dois sentidos, porque existe receita e despesa avulsa', () => {
    expect(validarCategoriaParaTipo(TipoLancamento.RECEITA, CategoriaLancamento.OUTROS)).toBe(true);
    expect(validarCategoriaParaTipo(TipoLancamento.DESPESA, CategoriaLancamento.OUTROS)).toBe(true);
  });

  it('deve recusar tipo fora dos dois previstos', () => {
    expect(
      validarCategoriaParaTipo('TRANSFERENCIA' as TipoLancamento, CategoriaLancamento.FRETE),
    ).toBe(false);
  });
});

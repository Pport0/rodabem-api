import { validateCaminhao } from '../caminhaoValidation';

const valido = {
  placa: 'ABC1D23',
  modelo: 'FH 540',
  renavam: '12345678901',
  numeroEixos: '6',
};

describe('validateCaminhao - regra unica de cadastro e edicao (#50)', () => {
  it('nao deve acusar nada quando os campos estao corretos', () => {
    expect(validateCaminhao(valido)).toEqual({});
  });

  it('deve acusar os tres campos obrigatorios quando estao vazios, e aceitar eixos em branco', () => {
    expect(
      validateCaminhao({ placa: '', modelo: '', renavam: '', numeroEixos: '' }),
    ).toEqual({
      placa: 'Placa inválida (ex: ABC1234 ou ABC1D23)',
      modelo: 'Modelo é obrigatório',
      renavam: 'RENAVAM inválido',
    });
  });

  it('deve recusar placa com menos de 7 caracteres', () => {
    expect(validateCaminhao({ ...valido, placa: 'ABC123' }).placa).toBeDefined();
  });

  it('deve recusar RENAVAM com menos de 9 digitos', () => {
    expect(validateCaminhao({ ...valido, renavam: '12345678' }).renavam).toBe('RENAVAM inválido');
  });

  it.each(['1', '2.5', 'abc', '21'])('deve recusar numero de eixos "%s"', (numeroEixos) => {
    expect(validateCaminhao({ ...valido, numeroEixos }).numeroEixos).toBe(
      'Informe um número de eixos entre 2 e 20',
    );
  });
});

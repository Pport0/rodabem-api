export interface CaminhaoFormErrors {
  placa?: string;
  modelo?: string;
  renavam?: string;
  numeroEixos?: string;
}

export interface CaminhaoFormValues {
  placa: string;
  modelo: string;
  renavam: string;
  numeroEixos: string;
}

// Regra unica para cadastro e edicao do caminhao (#50).
export function validateCaminhao({
  placa,
  modelo,
  renavam,
  numeroEixos,
}: CaminhaoFormValues): CaminhaoFormErrors {
  const errors: CaminhaoFormErrors = {};
  const numeroEixosValue = Number(numeroEixos);

  if (!placa.trim() || placa.replace(/[^A-Z0-9]/g, "").length < 7) {
    errors.placa = "Placa inválida (ex: ABC1234 ou ABC1D23)";
  }
  if (!modelo.trim()) errors.modelo = "Modelo é obrigatório";
  if (!renavam.trim() || renavam.replace(/\D/g, "").length < 9) {
    errors.renavam = "RENAVAM inválido";
  }
  if (numeroEixos.trim()) {
    if (!Number.isInteger(numeroEixosValue) || numeroEixosValue < 2 || numeroEixosValue > 20) {
      errors.numeroEixos = "Informe um número de eixos entre 2 e 20";
    }
  }

  return errors;
}

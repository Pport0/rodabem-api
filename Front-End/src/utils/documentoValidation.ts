export interface DocumentoFormErrors {
  nome?: string;
  numero?: string;
  dataEmissao?: string;
  dataVencimento?: string;
}

export interface DocumentoFormValues {
  nome: string;
  numero: string;
  dataEmissao: Date | null;
  dataVencimento: Date | null;
}

// Regra unica para cadastro e edicao do documento (#50).
export function validateDocumento({
  nome,
  numero,
  dataEmissao,
  dataVencimento,
}: DocumentoFormValues): DocumentoFormErrors {
  const errors: DocumentoFormErrors = {};

  if (!nome.trim()) errors.nome = "Nome do documento é obrigatório";
  if (!numero.trim()) errors.numero = "Número é obrigatório";
  if (!dataEmissao) errors.dataEmissao = "Data de emissão obrigatória";
  if (!dataVencimento) {
    errors.dataVencimento = "Data de vencimento obrigatória";
  }
  if (dataEmissao && dataVencimento && dataVencimento < dataEmissao) {
    errors.dataVencimento =
      "A data de vencimento não pode ser anterior à emissão";
  }

  return errors;
}

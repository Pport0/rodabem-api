import { IsDateString, IsOptional } from 'class-validator';

export class RelatorioAbastecimentoQueryDto {
  @IsOptional()
  @IsDateString({}, { message: 'dataInicio deve ser uma data válida.' })
  dataInicio?: string;

  @IsOptional()
  @IsDateString({}, { message: 'dataFim deve ser uma data válida.' })
  dataFim?: string;
}

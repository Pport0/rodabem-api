import ScaledText from '@/components/scaledText';
import { UpdateDocumentoDto } from '@/@types/documento';
import { DateField } from '@/components/dateField';
import Input from '@/components/input';
import colors from '@/constants/colors';
import { updateDocumento } from '@/services/documentoService';
import { useToast } from '@/shared/ui/molecules/Toast';
import { DocumentoFormErrors, validateDocumento } from '@/utils/documentoValidation';
import { queryClient } from '@/utils/queryClient';
import { syncExpiryNotifications } from '@/services/vencimentoNotifications';
import { useMutation } from '@tanstack/react-query';
import axios from 'axios';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useColorScheme,
  View,
} from 'react-native';

interface FormErrors extends DocumentoFormErrors {
  id?: string;
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (Array.isArray(message)) return message[0];
    if (typeof message === 'string') return message;
  }

  return 'Erro ao atualizar documento';
}

function parseRouteDate(value?: string | string[]) {
  if (!value) return null;
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsedDate = new Date(rawValue);
  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
}

function parseRouteString(value?: string | string[]) {
  if (!value) return '';
  return Array.isArray(value) ? value[0] : value;
}

export default function EditarDocumento() {
  const colorScheme = useColorScheme();
  const primaryColor = colors[colorScheme ?? 'light'].primary;
  const { show } = useToast();
  const params = useLocalSearchParams<{
    id?: string;
    nome?: string;
    numero?: string;
    dataEmissao?: string;
    dataVencimento?: string;
    observacao?: string;
    renovar?: string;
  }>();

  // Renovar e a mesma edicao, com uma diferenca de intencao: as datas antigas venceram, entao a
  // tela chega pedindo as novas em vez de repetir as que nao valem mais.
  const renovando = parseRouteString(params.renovar) === '1';

  const documentoId = useMemo(() => {
    const parsedId = Number(parseRouteString(params.id));
    return Number.isFinite(parsedId) ? parsedId : null;
  }, [params.id]);

  const [nome, setNome] = useState(() => parseRouteString(params.nome));
  const [numero, setNumero] = useState(() => parseRouteString(params.numero));
  const [dataEmissao, setDataEmissao] = useState<Date | null>(() =>
    renovando ? null : parseRouteDate(params.dataEmissao)
  );
  const [dataVencimento, setDataVencimento] = useState<Date | null>(() =>
    renovando ? null : parseRouteDate(params.dataVencimento)
  );
  const [observacao, setObservacao] = useState(() =>
    parseRouteString(params.observacao)
  );
  const [errors, setErrors] = useState<FormErrors>({});

  const { mutate, isPending } = useMutation({
    mutationFn: (data: UpdateDocumentoDto) => {
      if (!documentoId) {
        throw new Error('Documento inválido');
      }

      return updateDocumento(documentoId, data);
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ['documentos'] });
      await syncExpiryNotifications();
      show(renovando ? 'Renovação registrada!' : 'Documento atualizado com sucesso!', {
        type: 'success',
        backgroundColor: '#10B981',
      });
      router.back();
    },
    onError: (error) => {
      show(getErrorMessage(error), {
        type: 'error',
        backgroundColor: '#E53E3E',
      });
    },
  });

  const validate = () => {
    const newErrors: FormErrors = validateDocumento({ nome, numero, dataEmissao, dataVencimento });

    if (!documentoId) newErrors.id = 'Documento inválido para edição';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = () => {
    if (!validate()) return;

    mutate({
      nome: nome.trim(),
      numero: numero.trim(),
      dataEmissao: dataEmissao!.toISOString(),
      dataVencimento: dataVencimento!.toISOString(),
      observacao: observacao.trim(),
    });
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleContainer}>
          <ScaledText style={styles.title}>
            {renovando ? 'RENOVAR DOCUMENTO' : 'EDITAR DOCUMENTO'}
          </ScaledText>
          <ScaledText style={styles.subtitle}>
            {renovando
              ? 'Informe a emissão e o vencimento do documento renovado'
              : 'Atualize os dados e o vencimento do documento'}
          </ScaledText>
        </View>

        <View style={styles.divider} />

        {!!errors.id && <ScaledText style={styles.errorText}>{errors.id}</ScaledText>}

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>NOME DO DOCUMENTO *</ScaledText>
          <Input
            placeholder="Ex: CRLV, ANTT, Seguro"
            value={nome}
            onChangeText={setNome}
            autoCapitalize="words"
          />
          {errors.nome && <ScaledText style={styles.errorText}>{errors.nome}</ScaledText>}
        </View>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>NÚMERO *</ScaledText>
          <Input
            placeholder="Número do documento"
            value={numero}
            onChangeText={setNumero}
          />
          {errors.numero && (
            <ScaledText style={styles.errorText}>{errors.numero}</ScaledText>
          )}
        </View>

        <View style={styles.row}>
          <View style={styles.dateColumn}>
            <DateField
              label="DATA DE EMISSÃO *"
              value={dataEmissao}
              onChange={setDataEmissao}
              error={errors.dataEmissao}
            />
          </View>
          <View style={styles.dateColumn}>
            <DateField
              label="DATA DE VENCIMENTO *"
              value={dataVencimento}
              onChange={setDataVencimento}
              error={errors.dataVencimento}
            />
          </View>
        </View>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>OBSERVAÇÃO</ScaledText>
          <Input
            placeholder="Observações adicionais (opcional)"
            value={observacao}
            onChangeText={setObservacao}
            multiline
            numberOfLines={3}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.submitButton,
            { backgroundColor: primaryColor },
            isPending && styles.submitButtonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={isPending}
          activeOpacity={0.85}
        >
          {isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <ScaledText style={styles.submitButtonText}>
              {renovando ? 'REGISTRAR RENOVAÇÃO' : 'SALVAR ALTERAÇÕES'}
            </ScaledText>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  container: {
    padding: 20,
    paddingBottom: 40,
    gap: 16,
  },
  titleContainer: {
    gap: 4,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111',
  },
  subtitle: {
    fontSize: 14,
    color: '#888',
  },
  divider: {
    height: 1,
    backgroundColor: '#eee',
    marginVertical: 4,
  },
  label: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#333',
    letterSpacing: 0.4,
  },
  fieldContainer: {
    gap: 6,
  },
  errorText: {
    fontSize: 12,
    color: '#E53E3E',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  dateColumn: {
    flex: 1,
  },
  submitButton: {
    borderRadius: 16,
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
});

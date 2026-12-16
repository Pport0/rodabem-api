import ScaledText from '@/components/scaledText';
import { ComposicaoVeicular, HistoricoFreteItem, SimularFreteDto, TipoCarga } from "@/@types/frete";
import Input from "@/components/input";
import { EspacoAnuncio } from "@/components/espacoAnuncio";
import { QueryErrorState } from "@/components/queryErrorState";
import colors from "@/constants/colors";
import { getHistoricoFrete, simularFrete } from "@/services/freteService";
import { Toast } from "@/shared/ui/molecules/Toast";
import { queryClient } from "@/utils/queryClient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  RefreshControl,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";

const loadOptions: { value: TipoCarga; label: string }[] = [
  { value: "GERAL", label: "Geral" },
  { value: "GRANEL_SOLIDO", label: "Granel sólido" },
  { value: "GRANEL_LIQUIDO", label: "Granel líquido" },
  { value: "FRIGORIFICADA", label: "Frigorificada ou aquecida" },
  { value: "CONTEINER", label: "Conteinerizada" },
  { value: "NEOGRANEL", label: "Neogranel" },
  { value: "GRANEL_PRESSURIZADO", label: "Granel pressurizada" },
  { value: "PERIGOSA_GERAL", label: "Perigosa geral" },
  { value: "PERIGOSA_GRANEL_SOLIDO", label: "Perigosa granel sólido" },
  { value: "PERIGOSA_GRANEL_LIQUIDO", label: "Perigosa granel líquido" },
  { value: "PERIGOSA_FRIGORIFICADA", label: "Perigosa frigorificada" },
  { value: "PERIGOSA_CONTEINERIZADA", label: "Perigosa conteinerizada" },
];

const composicaoOptions: { value: ComposicaoVeicular; label: string }[] = [
  { value: "COM_CARRETA", label: "Com carreta" },
  { value: "SEM_CARRETA", label: "Somente cavalo (sem carreta)" },
];

const AVISO_SEM_CARRETA = "Sem carreta, a ANTT só tem valores para 4 eixos ou mais.";

// Entrada no padrao brasileiro (RNF-03): "1.234,5" -> 1234.5; sem virgula, o ponto e decimal.
function parsePtBrNumber(value: string): number {
  const normalized = value.trim();
  if (!normalized) return Number.NaN;
  return Number(normalized.includes(",")
    ? normalized.replace(/\./g, "").replace(",", ".")
    : normalized);
}

function getErrorMessage(error: any): string {
  const message = error?.response?.data?.message || "Não foi possível calcular o frete.";
  return Array.isArray(message) ? message[0] : message;
}

// O 404 do back traz o tipo de carga como codigo (ex.: GRANEL_SOLIDO); troca pelo nome da tela
// e, sem carreta, explica a restricao de eixos.
function getTabelaAnttMessage(error: any, payload: SimularFreteDto): string | null {
  if (error?.response?.status !== 404) return null;
  const label = loadOptions.find((option) => option.value === payload.tipoCarga)?.label;
  let message = getErrorMessage(error);
  if (label) message = message.replace(payload.tipoCarga, label.toLowerCase());
  return payload.composicaoVeicular === "SEM_CARRETA" ? `${message} ${AVISO_SEM_CARRETA}` : message;
}

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// Padrao brasileiro (RNF-03): virgula decimal e ponto de milhar; toFixed usa sempre ponto.
function formatNumber(value: number, fractionDigits: number) {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function formatPercent(value: number) {
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("pt-BR");
}

function formatReferenceDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("pt-BR");
}

function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (!hours) return `${mins} min`;
  return `${hours}h ${mins}min`;
}

function HistoryCard({ item, primaryColor }: { item: HistoricoFreteItem; primaryColor: string }) {
  return (
    <View style={styles.historyCard}>
      <View style={styles.historyTop}>
        <View style={{ flex: 1 }}>
          <ScaledText style={styles.historyRoute}>{item.origem}</ScaledText>
          <ScaledText style={styles.historyArrow}>até {item.destino}</ScaledText>
        </View>
        <ScaledText style={[styles.historyValue, { color: primaryColor }]}>
          {formatCurrency(item.valorLiquidoEstimado)}
        </ScaledText>
      </View>
      <View style={styles.historyMetaRow}>
        <ScaledText style={styles.historyMeta}>{formatNumber(item.distanciaKm, 1)} km</ScaledText>
        <ScaledText style={styles.historyMeta}>{formatCurrency(item.valorMinimoAntt)} ANTT</ScaledText>
        <ScaledText style={styles.historyMeta}>{formatDate(item.createdAt)}</ScaledText>
      </View>
    </View>
  );
}

export default function FreteScreen() {
  const colorScheme = useColorScheme();
  const primaryColor = colors[colorScheme ?? "light"].primary;

  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [paradas, setParadas] = useState("");
  const [tipoCarga, setTipoCarga] = useState<TipoCarga>("GERAL");
  const [consumoManual, setConsumoManual] = useState("");
  const [precoCombustivel, setPrecoCombustivel] = useState("");
  const [pedagiosManual, setPedágiosManual] = useState("");
  const [retornoVazio, setRetornoVazio] = useState(false);
  const [altoDesempenho, setAltoDesempenho] = useState(false);
  const [composicao, setComposicao] = useState<ComposicaoVeicular>("COM_CARRETA");
  const [lucro, setLucro] = useState("");
  const [erroTabelaAntt, setErroTabelaAntt] = useState<string | null>(null);

  const historicoQuery = useQuery({
    queryKey: ["historico-frete"],
    queryFn: getHistoricoFrete,
  });

  const simulationMutation = useMutation({
    mutationFn: simularFrete,
    onMutate: () => setErroTabelaAntt(null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["historico-frete"] });
      Toast.show("Simulação realizada com sucesso.", {
        type: "success",
        backgroundColor: "#10B981",
      });
    },
    onError: (error: any, payload) => {
      const tabelaMessage = getTabelaAnttMessage(error, payload);
      setErroTabelaAntt(tabelaMessage);
      Toast.show(tabelaMessage ?? getErrorMessage(error), {
        type: "error",
        backgroundColor: "#E53E3E",
      });
    },
  });

  const latestResult = simulationMutation.data;

  const summary = useMemo(() => {
    if (!latestResult) return null;
    return [
      { label: "Distancia", value: `${formatNumber(latestResult.distanciaKm, 1)} km` },
      { label: "Duracao", value: durationLabel(latestResult.duracaoMinutos) },
      { label: "Combustível", value: formatCurrency(latestResult.custoCombustivel) },
      { label: "Pedágios", value: formatCurrency(latestResult.pedagiosEstimados) },
    ];
  }, [latestResult]);

  const handleSubmit = () => {
    if (!origem.trim() || !destino.trim() || !precoCombustivel.trim()) {
      Toast.show("Preencha origem, destino e preço do combustível.", {
        type: "error",
        backgroundColor: "#E53E3E",
      });
      return;
    }

    simulationMutation.mutate({
      origem: origem.trim(),
      destino: destino.trim(),
      paradasIntermediarias: paradas
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean),
      tipoCarga,
      consumoMedioKmLOverride: consumoManual
        ? Number(consumoManual.replace(",", "."))
        : undefined,
      precoCombustivel: Number(precoCombustivel.replace(",", ".")),
      pedagiosManual: pedagiosManual
        ? Number(pedagiosManual.replace(",", "."))
        : undefined,
      retornoVazio,
      altoDesempenho,
      composicaoVeicular: composicao,
      percentualLucroDesejado: lucro.trim() ? parsePtBrNumber(lucro) : undefined,
    });
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={historicoQuery.isRefetching}
          onRefresh={() => historicoQuery.refetch()}
          tintColor={primaryColor}
        />
      }
    >
      <View style={[styles.heroCard, { backgroundColor: primaryColor }]}>
        <View style={styles.heroText}>
          <ScaledText style={styles.heroEyebrow}>CALCULADORA DE FRETE</ScaledText>
          <ScaledText style={styles.heroTitle}>Simule custos, ANTT e retorno estimado.</ScaledText>
        </View>
        <View style={styles.heroBadge}>
          <Ionicons name="trail-sign-outline" size={28} color="#fff" />
        </View>
      </View>

      <View style={styles.formCard}>
        <ScaledText style={styles.sectionTitle}>DADOS DA VIAGEM</ScaledText>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>ORIGEM *</ScaledText>
          <Input placeholder="Cidade, estado ou endereço" value={origem} onChangeText={setOrigem} />
        </View>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>DESTINO *</ScaledText>
          <Input placeholder="Cidade, estado ou endereço" value={destino} onChangeText={setDestino} />
        </View>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>PARADAS INTERMEDIÁRIAS</ScaledText>
          <Input
            placeholder="Uma parada por linha"
            value={paradas}
            onChangeText={setParadas}
            multiline
            numberOfLines={3}
          />
        </View>

        <ScaledText style={[styles.groupLabel, { color: primaryColor }]}>TIPO DE CARGA</ScaledText>
        <View style={styles.chipsRow}>
          {loadOptions.map((option) => {
            const active = option.value === tipoCarga;
            return (
              <TouchableOpacity
                key={option.value}
                style={[
                  styles.chip,
                  active && { backgroundColor: primaryColor, borderColor: primaryColor },
                ]}
                onPress={() => setTipoCarga(option.value)}
                activeOpacity={0.85}
              >
                <ScaledText style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</ScaledText>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.row}>
          <View style={[styles.fieldContainer, styles.flex]}>
            <ScaledText style={styles.label}>PREÇO COMBUSTÍVEL *</ScaledText>
            <Input
              placeholder="Ex: 6,29"
              value={precoCombustivel}
              onChangeText={(text) => setPrecoCombustivel(text.replace(/[^0-9.,]/g, ""))}
              keyboardType="decimal-pad"
            />
          </View>
          <View style={[styles.fieldContainer, styles.flex]}>
            <ScaledText style={styles.label}>PEDÁGIOS</ScaledText>
            <Input
              placeholder="Opcional"
              value={pedagiosManual}
              onChangeText={(text) => setPedágiosManual(text.replace(/[^0-9.,]/g, ""))}
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>CONSUMO MÉDIO MANUAL (KM/L)</ScaledText>
          <Input
            placeholder="Ex: 3,2"
            value={consumoManual}
            onChangeText={(text) => setConsumoManual(text.replace(/[^0-9.,]/g, ""))}
            keyboardType="decimal-pad"
          />
          <ScaledText style={styles.switchSubtitle}>
            Opcional. Sobrescreve a média de consumo calculada pelo aplicativo.
          </ScaledText>
        </View>

        <ScaledText style={[styles.groupLabel, { color: primaryColor }]}>COMPOSIÇÃO</ScaledText>
        <View style={styles.chipsRow}>
          {composicaoOptions.map((option) => {
            const active = option.value === composicao;
            return (
              <TouchableOpacity
                key={option.value}
                style={[
                  styles.chip,
                  active && { backgroundColor: primaryColor, borderColor: primaryColor },
                ]}
                onPress={() => setComposicao(option.value)}
                activeOpacity={0.85}
              >
                <ScaledText style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</ScaledText>
              </TouchableOpacity>
            );
          })}
        </View>
        {composicao === "SEM_CARRETA" && <ScaledText style={styles.switchSubtitle}>{AVISO_SEM_CARRETA}</ScaledText>}

        <View style={styles.fieldContainer}>
          <ScaledText style={styles.label}>LUCRO DESEJADO (%)</ScaledText>
          <Input
            placeholder="Ex: 20"
            value={lucro}
            onChangeText={(text) => setLucro(text.replace(/[^0-9.,]/g, ""))}
            keyboardType="decimal-pad"
          />
          <ScaledText style={styles.switchSubtitle}>Opcional. Calcula um valor sugerido de cobrança sobre os custos.</ScaledText>
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchTextGroup}>
            <ScaledText style={styles.switchTitle}>Retorno vazio</ScaledText>
            <ScaledText style={styles.switchSubtitle}>Dobra distancia e pedagios para volta sem carga.</ScaledText>
          </View>
          <Switch
            value={retornoVazio}
            onValueChange={setRetornoVazio}
            trackColor={{ false: "#ddd", true: "#f5b08c" }}
            thumbColor={retornoVazio ? primaryColor : "#fff"}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchTextGroup}>
            <ScaledText style={styles.switchTitle}>Alto desempenho</ScaledText>
            <ScaledText style={styles.switchSubtitle}>Guarda a simulação com essa classificação.</ScaledText>
          </View>
          <Switch
            value={altoDesempenho}
            onValueChange={setAltoDesempenho}
            trackColor={{ false: "#ddd", true: "#f5b08c" }}
            thumbColor={altoDesempenho ? primaryColor : "#fff"}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.primaryButton,
            { backgroundColor: primaryColor },
            simulationMutation.isPending && styles.buttonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={simulationMutation.isPending}
          activeOpacity={0.85}
        >
          <ScaledText style={styles.primaryButtonText}>
            {simulationMutation.isPending ? "CALCULANDO..." : "SIMULAR FRETE"}
          </ScaledText>
        </TouchableOpacity>
      </View>

      {latestResult && (
        <View style={styles.resultCard}>
          <View style={styles.resultHeader}>
            <ScaledText style={styles.sectionTitle}>ÚLTIMA SIMULAÇÃO</ScaledText>
            <ScaledText
              style={[
                styles.resultProfit,
                { color: latestResult.abaixoMinimoAntt ? "#E53E3E" : "#10B981" },
              ]}
            >
              {formatCurrency(latestResult.valorLiquidoEstimado)}
            </ScaledText>
          </View>

          <ScaledText style={styles.resultRoute}>
            {latestResult.origem} ate {latestResult.destino}
          </ScaledText>

          <View style={styles.summaryGrid}>
            {summary?.map((item) => (
              <View key={item.label} style={styles.summaryCard}>
                <ScaledText style={styles.summaryLabel}>{item.label}</ScaledText>
                <ScaledText style={styles.summaryValue}>{item.value}</ScaledText>
              </View>
            ))}
          </View>

          <View style={styles.valuesBox}>
            <View style={styles.detailLine}>
              {/* Rotulo conferido pelo fluxo Maestro frete/simula-e-mostra-o-resultado. */}
              <ScaledText style={styles.detailLabel}>Valor mínimo ANTT</ScaledText>
              <ScaledText style={styles.detailValue}>{formatCurrency(latestResult.valorMinimoAntt)}</ScaledText>
            </View>
            {latestResult.tabelaAnttReferencia && (
              <ScaledText style={styles.referenceText}>
                Referência: {latestResult.tabelaAnttReferencia.resolucao}, vigente desde {formatReferenceDate(latestResult.tabelaAnttReferencia.vigenteDesde)}.
              </ScaledText>
            )}
            {typeof latestResult.custoTotal === "number" && (
              <View style={styles.detailLine}>
                <ScaledText style={styles.detailLabel}>Custos estimados (combustível + pedágios)</ScaledText>
                <ScaledText style={styles.detailValue}>{formatCurrency(latestResult.custoTotal)}</ScaledText>
              </View>
            )}
            {latestResult.valorSugerido !== null && latestResult.valorSugerido !== undefined && (
              <View style={styles.detailLine}>
                <ScaledText style={[styles.detailLabel, styles.suggestedLabel]}>
                  Valor sugerido ({formatPercent(latestResult.percentualLucroDesejado ?? 0)} de lucro)
                </ScaledText>
                <ScaledText style={[styles.suggestedValue, { color: primaryColor }]}>
                  {formatCurrency(latestResult.valorSugerido)}
                </ScaledText>
              </View>
            )}
          </View>
          <View style={styles.detailLine}>
            <ScaledText style={styles.detailLabel}>Litros necessarios</ScaledText>
            <ScaledText style={styles.detailValue}>{formatNumber(latestResult.litrosNecessarios, 2)} L</ScaledText>
          </View>
          <View style={styles.detailLine}>
            <ScaledText style={styles.detailLabel}>Consumo usado</ScaledText>
            <ScaledText style={styles.detailValue}>{formatNumber(latestResult.consumoMedioKmL, 2)} km/L</ScaledText>
          </View>

          {(latestResult.avisos?.length
            ? latestResult.avisos
            : latestResult.aviso
              ? [latestResult.aviso]
              : []
          ).map((aviso) => (
            <View style={styles.warningBox} key={aviso}>
              <Ionicons name="warning-outline" size={18} color="#B91C1C" />
              <ScaledText style={styles.warningText}>{aviso}</ScaledText>
            </View>
          ))}
        </View>
      )}

      {/* Secao 9.1: o espaco de publicidade fica abaixo do resultado, e so existe quando ha resultado. */}
      {!!latestResult && <EspacoAnuncio espaco="FRETE_RESULTADO" />}

      {!latestResult && !!erroTabelaAntt && (
        <View style={styles.warningBox}>
          <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
          <ScaledText style={styles.warningText}>{erroTabelaAntt}</ScaledText>
        </View>
      )}

      <View style={styles.historySection}>
        <ScaledText style={styles.sectionTitle}>HISTÓRICO DE SIMULAÇÕES</ScaledText>
        {historicoQuery.isLoading ? (
          <ActivityIndicator style={{ paddingVertical: 20 }} color={primaryColor} />
        ) : historicoQuery.isError ? (
          <QueryErrorState
            message="Não foi possível carregar o histórico de simulações."
            onRetry={() => { void historicoQuery.refetch(); }}
          />
        ) : historicoQuery.data?.length ? (
          historicoQuery.data.map((item) => (
            <HistoryCard key={item.id} item={item} primaryColor={primaryColor} />
          ))
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="receipt-outline" size={48} color="#d8d8d8" />
            <ScaledText style={styles.emptyTitle}>Nenhuma simulação registrada</ScaledText>
            <ScaledText style={styles.emptySubtitle}>A primeira simulação aparecerá aqui.</ScaledText>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: "#f5f5f5",
  },
  content: {
    padding: 20,
    paddingBottom: 40,
    gap: 18,
  },
  heroCard: {
    borderRadius: 24,
    padding: 22,
    flexDirection: "row",
    alignItems: "center",
  },
  heroText: {
    flex: 1,
    gap: 6,
  },
  heroEyebrow: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  heroTitle: {
    color: "#fff",
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700",
  },
  heroBadge: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  formCard: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: "#ececec",
    gap: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#555",
    letterSpacing: 0.9,
  },
  fieldContainer: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#333",
    letterSpacing: 0.4,
  },
  groupLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    marginTop: 4,
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  chip: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#fff",
  },
  chipText: {
    color: "#555",
    fontSize: 13,
    fontWeight: "600",
  },
  chipTextActive: {
    color: "#fff",
  },
  row: {
    flexDirection: "row",
    gap: 12,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    backgroundColor: "#fafafa",
    borderRadius: 16,
    padding: 14,
  },
  switchTextGroup: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#222",
  },
  switchSubtitle: {
    fontSize: 12,
    color: "#8a8a8a",
    lineHeight: 17,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  resultCard: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: "#ececec",
    gap: 12,
  },
  resultHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  resultProfit: {
    fontSize: 20,
    fontWeight: "700",
  },
  resultRoute: {
    fontSize: 15,
    color: "#222",
    fontWeight: "600",
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  summaryCard: {
    width: "48%",
    backgroundColor: "#f8f8f8",
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  summaryLabel: {
    fontSize: 11,
    color: "#888",
    textTransform: "uppercase",
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: "600",
    color: "#222",
  },
  detailLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  detailLabel: {
    fontSize: 13,
    color: "#666",
  },
  detailValue: {
    fontSize: 13,
    fontWeight: "600",
    color: "#222",
  },
  referenceText: {
    color: "#6b7280",
    fontSize: 12,
    lineHeight: 17,
    marginTop: -8,
    marginBottom: 8,
  },
  warningText: {
    flex: 1,
    color: "#B91C1C",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 14,
    padding: 12,
  },
  valuesBox: {
    backgroundColor: "#f8f8f8",
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  suggestedLabel: {
    fontWeight: "700",
    color: "#222",
  },
  suggestedValue: {
    fontSize: 16,
    fontWeight: "700",
  },
  historySection: {
    gap: 12,
  },
  historyCard: {
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#ececec",
    gap: 10,
  },
  historyTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  historyRoute: {
    fontSize: 15,
    fontWeight: "700",
    color: "#222",
  },
  historyArrow: {
    fontSize: 13,
    color: "#7d7d7d",
    marginTop: 2,
  },
  historyValue: {
    fontSize: 16,
    fontWeight: "700",
  },
  historyMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  historyMeta: {
    fontSize: 12,
    color: "#8a8a8a",
    backgroundColor: "#f8f8f8",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 30,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#333",
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#9a9a9a",
    textAlign: "center",
  },
});

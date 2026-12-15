import ScaledText from '@/components/scaledText';
import colors from "@/constants/colors";
import { Documento } from "@/@types/documento";
import { View, Text, TouchableOpacity, StyleSheet, useColorScheme } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

type DocumentStatus = "valido" | "vencendo" | "vencido";

// A janela de "vencendo" e parametro do back (DIAS_ALERTA_VENCIMENTO).
// Sem status do back, o front so afirma o que a data diz sozinha: se ja venceu.
function getDocumentStatus(dataVencimento: string): DocumentStatus {
  const vencido = new Date(dataVencimento).getTime() < Date.now();
  return vencido ? "vencido" : "valido";
}

function getBackendStatus(status?: string): DocumentStatus | null {
  switch (status?.toUpperCase()) {
    case "VALIDO":
      return "valido";
    case "VENCENDO":
      return "vencendo";
    case "EXPIRADO":
      return "vencido";
    default:
      return null;
  }
}

function getStatusConfig(primaryColor: string): Record<
  DocumentStatus,
  { label: string; color: string; borderColor: string }
> {
  return {
    valido: { label: "VÁLIDO", color: "#38A169", borderColor: "#38A169" },
    vencendo: {
      label: "VENCENDO EM BREVE",
      color: primaryColor,
      borderColor: primaryColor,
    },
    vencido: { label: "EXPIRADO", color: "#E53E3E", borderColor: "#E53E3E" },
  };
}

export function DocumentoCard({ documento, onEdit, onDelete, onViewFile, onRenew }: { documento: Documento; onEdit?: () => void; onDelete?: () => void; onViewFile?: () => void; onRenew?: () => void }) {
  const colorScheme = useColorScheme();
  const primaryColor = colors[colorScheme ?? 'light'].primary;

  const status = getBackendStatus(documento.status) ?? getDocumentStatus(documento.dataVencimento);
  const { label, color, borderColor } = getStatusConfig(primaryColor)[status];
  const isExpired = status === "vencido";
  const isExpiring = status === "vencendo";
  const vinculoLabel = documento.vinculo === "CAMINHAO" ? "Vinculado ao caminhão" : "Documento pessoal";

  const formattedDate = new Date(documento.dataVencimento).toLocaleDateString(
    "pt-BR"
  );

  return (
    <View style={[styles.docCard, { borderLeftColor: borderColor }]}>
      <View style={styles.docCardInner}>
        <View style={styles.docInfo}>
          <ScaledText style={[styles.docStatus, { color }]}>{label}</ScaledText>
          <ScaledText style={styles.docNome}>{documento.nome}</ScaledText>
          <ScaledText style={styles.docDate}>
            {isExpired ? "Expirou em: " : "Vencimento: "}
            {formattedDate}
          </ScaledText>
          <ScaledText style={styles.docLink}>{vinculoLabel}</ScaledText>
          {documento.possuiArquivo && onViewFile && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Ver arquivo de ${documento.nome}`}
              onPress={onViewFile}
              style={styles.viewFileButton}
              activeOpacity={0.75}
            >
              <Ionicons name="eye-outline" size={16} color={primaryColor} />
              <ScaledText style={[styles.viewFileText, { color: primaryColor }]}>Ver arquivo</ScaledText>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.docActions}>
          {(onEdit || onDelete) && <View style={styles.actionRow}>
            {onEdit && <TouchableOpacity accessibilityLabel="Editar documento" onPress={onEdit} style={styles.smallAction}><Ionicons name="create-outline" size={18} color={primaryColor} /></TouchableOpacity>}
            {onDelete && <TouchableOpacity accessibilityLabel="Excluir documento" onPress={onDelete} style={styles.smallAction}><Ionicons name="trash-outline" size={18} color="#E53E3E" /></TouchableOpacity>}
          </View>}
        </View>
      </View>

      {(isExpiring || isExpired) && onRenew && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Registrar renovação de ${documento.nome}`}
          onPress={onRenew}
          style={[styles.renewBtn, isExpiring && { borderColor: primaryColor }]}
          activeOpacity={0.7}
        >
          <ScaledText style={[styles.renewBtnText, isExpiring && { color: primaryColor }]}>
            REGISTRAR RENOVAÇÃO
          </ScaledText>
        </TouchableOpacity>
      )}
    </View>
  );
}


const styles = StyleSheet.create({
    docCard: {
      backgroundColor: "#fff",
      borderRadius: 12,
      borderLeftWidth: 4,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.06,
      shadowRadius: 4,
      elevation: 2,
    },
    docCardInner: {
      flexDirection: "row",
      alignItems: "flex-start",
      padding: 16,
      gap: 12,
    },
    docInfo: {
      flex: 1,
      gap: 3,
    },
    docStatus: {
      fontSize: 11,
      fontWeight: "bold",
      letterSpacing: 0.5,
    },
    docNome: {
      fontSize: 18,
      fontWeight: "bold",
      color: "#111",
      marginTop: 2,
    },
  docDate: {
      fontSize: 13,
      color: "#888",
      marginTop: 2,
    },
    docLink: {
      fontSize: 12,
      color: "#9a9a9a",
      marginTop: 2,
    },
    docActions: {
      paddingTop: 2,
    },
    viewFileButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, marginTop: 8, paddingVertical: 5, paddingHorizontal: 9, borderRadius: 8, backgroundColor: "#fff5ee" },
    viewFileText: { fontSize: 12, fontWeight: "700" },
    actionRow: { flexDirection: "row", gap: 6, marginTop: 8 },
    smallAction: { width: 34, height: 34, borderRadius: 9, backgroundColor: "#f7f7f7", alignItems: "center", justifyContent: "center" },
    renewBtn: {
      marginHorizontal: 16,
      marginBottom: 14,
      borderWidth: 1.5,
      borderColor: "#E53E3E",
      borderRadius: 8,
      paddingVertical: 10,
      alignItems: "center",
    },
    renewBtnText: {
      color: "#E53E3E",
      fontWeight: "bold",
      fontSize: 13,
      letterSpacing: 0.5,
    },
  });

import ScaledText from '@/components/scaledText';
import Button from "@/shared/ui/base/button";
import Input from "@/components/input";
import colors from "@/constants/colors";
import { resetPassword } from "@/services/authService";
import { useToast } from "@/shared/ui/molecules/Toast";
import { useMutation } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, useColorScheme, View } from "react-native";

// Aceita o codigo puro ou o link inteiro, caso o e-mail passe a trazer um.
function extrairCodigo(valor: string): string {
  const texto = valor.trim();
  const match = texto.match(/[?&](?:codigo|token)=([^&\s]+)/);
  return match ? decodeURIComponent(match[1]) : texto;
}

function getApiMessage(error: unknown): string | undefined {
  if (error && typeof error === "object" && "response" in error) {
    const axiosError = error as {
      response?: { data?: { message?: string | string[] } };
    };
    const message = axiosError.response?.data?.message;
    if (Array.isArray(message) && message.length > 0) return message[0];
    if (typeof message === "string" && message) return message;
  }
  return undefined;
}

export default function ResetPassword() {
  const colorScheme = useColorScheme();
  const primaryColor = colors[colorScheme ?? "light"].primary;
  const { show } = useToast();
  const params = useLocalSearchParams<{ codigo?: string; token?: string; email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [codigo, setCodigo] = useState(params.codigo ?? params.token ?? "");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [error, setError] = useState("");
  const [codigoInvalido, setCodigoInvalido] = useState(false);

  useEffect(() => {
    const recebido = params.codigo ?? params.token;
    if (recebido) setCodigo(recebido);
  }, [params.codigo, params.token]);

  useEffect(() => {
    if (params.email) setEmail(params.email);
  }, [params.email]);

  const mutation = useMutation({
    mutationFn: () => resetPassword(email.trim(), extrairCodigo(codigo), novaSenha),
    onSuccess: ({ message }) => {
      show(message, { type: "success", backgroundColor: "#10B981" });
      router.replace("/login");
    },
    onError: (e: unknown) => {
      const message = getApiMessage(e);
      // Mensagem exata que a API devolve quando o codigo nao serve mais.
      if (message === "Código inválido ou expirado.") {
        setCodigoInvalido(true);
        return;
      }
      setError(message ?? "Não foi possível redefinir a senha. Verifique sua conexão e tente novamente.");
    },
  });

  const submit = () => {
    setCodigoInvalido(false);
    if (!email.trim()) return setError("Informe o e-mail da sua conta.");
    if (!extrairCodigo(codigo)) return setError("Informe o código recebido por e-mail.");
    if (novaSenha.length < 6) return setError("A nova senha deve ter no mínimo 6 caracteres.");
    if (novaSenha !== confirmarSenha) return setError("As senhas não coincidem.");
    setError("");
    mutation.mutate();
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <ScaledText style={styles.title}>REDEFINIR SENHA</ScaledText>
      <ScaledText style={styles.subtitle}>Informe o e-mail da conta, o código que enviamos e escolha uma nova senha.</ScaledText>
      <View style={styles.field}>
        <ScaledText style={styles.label}>E-MAIL</ScaledText>
        <Input
          placeholder="Digite o e-mail da sua conta"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          accessibilityLabel="E-mail da conta"
        />
      </View>
      <View style={styles.field}>
        <ScaledText style={styles.label}>CÓDIGO</ScaledText>
        <Input placeholder="Cole aqui o código do e-mail" value={codigo} onChangeText={setCodigo} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Código recebido por e-mail" />
      </View>
      <View style={styles.field}>
        <ScaledText style={styles.label}>NOVA SENHA</ScaledText>
        <Input placeholder="Digite a nova senha" value={novaSenha} onChangeText={setNovaSenha} type="password" />
      </View>
      <View style={styles.field}>
        <ScaledText style={styles.label}>CONFIRME A NOVA SENHA</ScaledText>
        <Input placeholder="Confirme a nova senha" value={confirmarSenha} onChangeText={setConfirmarSenha} type="password" />
      </View>
      {!!error && <ScaledText style={styles.error}>{error}</ScaledText>}
      {codigoInvalido && (
        <View style={styles.invalidBox}>
          <ScaledText style={styles.invalidText}>
            Este código é inválido ou já expirou. Cada código vale por 30 minutos e só pode ser usado uma vez.
          </ScaledText>
          <TouchableOpacity
            style={[styles.outlineButton, { borderColor: primaryColor }]}
            onPress={() => router.replace("/forgotPassword")}
            activeOpacity={0.85}
          >
            <ScaledText style={[styles.outlineButtonText, { color: primaryColor }]}>PEDIR NOVO E-MAIL</ScaledText>
          </TouchableOpacity>
        </View>
      )}
      <Button
        height={56}
        width={Dimensions.get("window").width - 40}
        backgroundColor={primaryColor}
        onPress={submit}
        isLoading={mutation.isPending}
        disabled={mutation.isPending}
      >
        <ScaledText style={styles.buttonText}>REDEFINIR SENHA</ScaledText>
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 20, gap: 20 },
  title: { fontSize: 24, fontWeight: "bold", textAlign: "center", color: "#222" },
  subtitle: { fontSize: 15, color: "#666", textAlign: "center" },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: "bold", letterSpacing: 0.5 },
  error: { fontSize: 13, color: "#E53E3E" },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "bold", letterSpacing: 0.5 },
  invalidBox: { gap: 12, padding: 16, borderRadius: 14, backgroundColor: "#FEF2F2", borderWidth: 1, borderColor: "#FECACA" },
  invalidText: { fontSize: 14, color: "#991B1B", textAlign: "center" },
  outlineButton: { borderWidth: 1.5, borderRadius: 14, height: 52, justifyContent: "center", alignItems: "center" },
  outlineButtonText: { fontWeight: "bold", fontSize: 14, letterSpacing: 0.5 },
});

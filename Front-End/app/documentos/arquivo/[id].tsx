import ScaledText from '@/components/scaledText';
import Header from '@/components/header';
import { QueryErrorState } from '@/components/queryErrorState';
import { getDocumentoArquivoUrl } from '@/services/documentoService';
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, TouchableOpacity, View } from 'react-native';

function isPdfUrl(url: string) {
  return /\.pdf(?:$|[?#])/i.test(url);
}

export default function DocumentoArquivoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const documentId = Number(id);
  const validDocumentId = Number.isInteger(documentId) && documentId > 0;
  const fileQuery = useQuery({
    queryKey: ['documento-arquivo', documentId],
    queryFn: () => getDocumentoArquivoUrl(documentId),
    enabled: validDocumentId,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const url = fileQuery.data;
  const isPdf = Boolean(url && isPdfUrl(url));
  const openedPdfUrl = useRef<string | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [imageError, setImageError] = useState(false);

  const openPdf = useCallback(async () => {
    if (!url) return;
    try {
      await WebBrowser.openBrowserAsync(url);
      setPdfError(false);
    } catch {
      setPdfError(true);
    }
  }, [url]);

  useEffect(() => {
    if (!isPdf || !url || openedPdfUrl.current === url) return;
    openedPdfUrl.current = url;
    void openPdf();
  }, [isPdf, openPdf, url]);

  if (!validDocumentId) {
    return <View style={styles.center}><ScaledText style={styles.statusText}>Documento inválido.</ScaledText></View>;
  }

  if (fileQuery.isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
        <ScaledText style={styles.statusText}>Carregando arquivo...</ScaledText>
      </View>
    );
  }

  if (fileQuery.isError || !url) {
    return (
      <QueryErrorState
        message="Não foi possível abrir o arquivo deste documento."
        onRetry={() => { void fileQuery.refetch(); }}
      />
    );
  }

  if (isPdf) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ header: () => <Header title="Arquivo do documento" /> }} />
        <ScaledText style={styles.statusText}>
          {pdfError ? 'Não foi possível abrir o PDF.' : 'O PDF foi aberto no navegador do aplicativo.'}
        </ScaledText>
        <TouchableOpacity style={styles.openAgainButton} onPress={() => { void openPdf(); }} activeOpacity={0.8}>
          <ScaledText style={styles.openAgainText}>{pdfError ? 'Tentar novamente' : 'Abrir PDF novamente'}</ScaledText>
        </TouchableOpacity>
      </View>
    );
  }

  if (imageError) {
    return (
      <QueryErrorState
        message="Não foi possível exibir a imagem deste documento."
        onRetry={() => { setImageError(false); void fileQuery.refetch(); }}
      />
    );
  }

  return (
    <View style={styles.imageContainer}>
      <Stack.Screen options={{ header: () => <Header title="Arquivo do documento" /> }} />
      <Image
        source={{ uri: url }}
        style={styles.image}
        resizeMode="contain"
        accessibilityLabel="Arquivo anexado ao documento"
        onError={() => setImageError(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: '#f5f5f5' },
  statusText: { color: '#555', fontSize: 14, textAlign: 'center' },
  openAgainButton: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 12, backgroundColor: '#2f2f2f' },
  openAgainText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  imageContainer: { flex: 1, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
});

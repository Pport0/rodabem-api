import ScaledText from '@/components/scaledText';
import { Anuncio, EspacoAnuncio as Espaco, enderecoDaArte, listarAnuncios } from "@/services/anuncioService";
import { useQuery } from "@tanstack/react-query";
import { Image, Linking, StyleSheet, TouchableOpacity, View } from "react-native";

/**
 * Espaço de publicidade dos dois lugares que a seção 9.1 nomeia: o rodapé da tela inicial e a área
 * abaixo do resultado da simulação de frete. O anúncio é a arte do anunciante, exibida como veio.
 *
 * Sem anúncio, ou com a consulta falhando, não ocupa um pixel: a RNE-14 não deixa a publicidade
 * comprometer a funcionalidade principal.
 */
export function EspacoAnuncio({ espaco }: { espaco: Espaco }) {
  const { data, isError } = useQuery({
    queryKey: ["anuncios", espaco],
    queryFn: () => listarAnuncios(espaco),
    // Anúncio não é dado do usuário: não precisa ser rebuscado a cada volta para a tela.
    staleTime: 5 * 60 * 1000,
  });

  if (isError) return null;

  const anuncios: Anuncio[] = data ?? [];
  if (anuncios.length === 0) return null;

  return (
    <View style={styles.bloco}>
      {anuncios.map((anuncio) => (
        <Banner key={anuncio.id} anuncio={anuncio} />
      ))}
    </View>
  );
}

function Banner({ anuncio }: { anuncio: Anuncio }) {
  // Banner é imagem: sem isto o anúncio, e a identificação que a RNE-14 exige, não chegam a quem
  // usa leitor de tela.
  const descricao = `Publicidade. ${anuncio.anunciante}. ${anuncio.textoAlternativo}`;

  const conteudo = (
    <>
      <Image
        source={{ uri: enderecoDaArte(anuncio.imagemUrl) }}
        style={styles.arte}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.selo}>
        <ScaledText style={styles.seloTexto}>PATROCINADO</ScaledText>
      </View>
    </>
  );

  if (!anuncio.destinoUrl) {
    return (
      <View style={styles.banner} accessible accessibilityLabel={descricao}>
        {conteudo}
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={styles.banner}
      activeOpacity={0.85}
      accessibilityRole="link"
      accessibilityLabel={descricao}
      onPress={() => { void Linking.openURL(anuncio.destinoUrl as string); }}
    >
      {conteudo}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bloco: {
    gap: 12,
  },
  banner: {
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  arte: {
    width: "100%",
    // Especificação do banner. Fixa, para a tela não saltar enquanto a arte carrega.
    aspectRatio: 3.2,
  },
  // Fica sobre a arte, e não dentro dela, porque identificar o anúncio não é escolha do
  // anunciante. A especificação do banner reserva este canto.
  selo: {
    position: "absolute",
    top: 8,
    left: 8,
    backgroundColor: "rgba(17, 24, 39, 0.78)",
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  seloTexto: {
    fontSize: 10,
    fontWeight: "bold",
    letterSpacing: 0.8,
    color: "#fff",
  },
});

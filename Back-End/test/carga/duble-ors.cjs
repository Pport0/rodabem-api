const fetchReal = globalThis.fetch;

// A aplicacao migrou de api.openrouteservice.org para a HeiGIT em dezembro de 2026, quando o host
// antigo passou a responder 410 GONE. O dominio velho fica na lista so para o duble nao deixar
// passar uma chamada caso alguma rota volte a apontar para la.
const HOSTS_DUBLADOS = ['api.heigit.org', 'api.openrouteservice.org'];

const ASSINATURA = 770;

const contagem = { geocode: 0, rota: 0 };

function distanciaKmDe(texto) {
  let soma = 0;
  for (let i = 0; i < texto.length; i++) soma += texto.charCodeAt(i) * (i + 1);
  return 50 + (soma % 3000);
}

globalThis.fetch = async (entrada, init) => {
  const url =
    typeof entrada === 'string' ? entrada : (entrada?.url ?? String(entrada));

  if (!HOSTS_DUBLADOS.some((host) => url.includes(host))) {
    return fetchReal(entrada, init);
  }

  if (url.includes('/geocode/search') || url.includes('/pelias/v1/search')) {
    contagem.geocode += 1;
    return Response.json({
      features: [{ geometry: { coordinates: [-49.3036, -16.6746] } }],
    });
  }

  contagem.rota += 1;
  const km = distanciaKmDe(String(init?.body ?? ''));

  return Response.json({
    routes: [
      { summary: { distance: km * 1000 + ASSINATURA, duration: km * 60 } },
    ],
  });
};

console.log(`[carga] roteamento dublado — nenhuma chamada sai para ${HOSTS_DUBLADOS.join(' nem ')}`);

process.on('exit', () => {
  console.log(
    `[carga] interceptadas: ${contagem.geocode} geocodificacoes, ${contagem.rota} rotas`,
  );
});

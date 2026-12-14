import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3100';
const SENHA = __ENV.SENHA || 'senha123';

// Os indices de 0 a COM_DADOS-1 foram semeados com caminhao e simulacoes por semear-frete.ts.
// Do COM_DADOS em diante o usuario existe e nao tem nada pendurado nele.
const COM_DADOS = Number(__ENV.COM_DADOS || 2000);
const TOTAL = Number(__ENV.USUARIOS || 8000);

const comDados = new Trend('exclusao_com_dados', true);
const semDados = new Trend('exclusao_sem_dados', true);
const contaComDados = new Counter('contas_com_dados');
const contaSemDados = new Counter('contas_sem_dados');

export const options = {
  scenarios: {
    carregado: {
      executor: 'shared-iterations',
      vus: 4,
      iterations: Number(__ENV.ITERACOES || 1200),
      maxDuration: '90s',
      exec: 'excluirCarregado',
    },
    vazio: {
      executor: 'shared-iterations',
      vus: 4,
      iterations: Number(__ENV.ITERACOES || 1200),
      maxDuration: '90s',
      exec: 'excluirVazio',
      startTime: '92s',
    },
  },
  thresholds: {
    exclusao_com_dados: ['p(95)<2000'],
    exclusao_sem_dados: ['p(95)<1000'],
    checks: ['rate>0.99'],
  },
};

const telefoneDe = (i) => `62${String(i).padStart(9, '0')}`;

// Cada iteracao precisa de um usuario so dela: excluir duas vezes o mesmo da 404 e mediria erro.
function indiceExclusivo(base) {
  return base + exec.scenario.iterationInTest;
}

function excluir(indice, metrica, contador, nome) {
  const entrada = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ telefone: telefoneDe(indice), senha: SENHA }),
    { headers: { 'Content-Type': 'application/json' }, tags: { etapa: 'login' } },
  );

  const token = entrada.json('access_token');
  if (!check(entrada, { [`${nome}: autentica`]: () => !!token })) return;

  const cabecalho = { headers: { Authorization: `Bearer ${token}` } };

  const perfil = http.get(`${BASE_URL}/users/me`, { ...cabecalho, tags: { etapa: 'perfil' } });
  const id = perfil.json('id');
  if (!check(perfil, { [`${nome}: perfil responde`]: () => !!id })) return;

  const resposta = http.del(`${BASE_URL}/users/${id}`, null, {
    ...cabecalho,
    tags: { etapa: 'exclusao' },
  });

  metrica.add(resposta.timings.duration);
  if (resposta.status === 200) contador.add(1);

  check(resposta, {
    [`${nome}: exclusao conclui`]: (r) => r.status === 200,
  });
}

export function excluirCarregado() {
  const indice = indiceExclusivo(0);
  if (indice >= COM_DADOS) {
    exec.test.abort(`sem usuarios com dados: pedi o indice ${indice}, so existem ${COM_DADOS}`);
  }
  excluir(indice, comDados, contaComDados, 'com dados');
}

export function excluirVazio() {
  const indice = indiceExclusivo(COM_DADOS);
  if (indice >= TOTAL) {
    exec.test.abort(`sem usuarios vazios: pedi o indice ${indice}, so existem ${TOTAL}`);
  }
  excluir(indice, semDados, contaSemDados, 'sem dados');
}

export function handleSummary(dados) {
  const metrica = (nome) => dados.metrics[nome]?.values ?? {};
  const carregado = metrica('exclusao_com_dados');
  const quantosCarregado = metrica('contas_com_dados').count ?? 0;
  const quantosVazio = metrica('contas_sem_dados').count ?? 0;
  const vazio = metrica('exclusao_sem_dados');
  const checks = metrica('checks');
  const razao =
    vazio['p(95)'] > 0 ? (carregado['p(95)'] / vazio['p(95)']).toFixed(1) : '?';

  const linhas = [
    '',
    `  contas excluidas com dados    ${quantosCarregado}`,
    `  contas excluidas sem dados    ${quantosVazio}`,
    '',
    `  com dados   p95   ${(carregado['p(95)'] ?? 0).toFixed(0)} ms   (mediana ${(carregado.med ?? 0).toFixed(0)} ms)`,
    `  sem dados   p95   ${(vazio['p(95)'] ?? 0).toFixed(0)} ms   (mediana ${(vazio.med ?? 0).toFixed(0)} ms)`,
    `  razao carregado / vazio       ${razao}x`,
    '',
    `  verificacoes aprovadas        ${((checks.rate ?? 0) * 100).toFixed(2)}%`,
    `  requisicoes com erro          ${metrica('http_req_failed').passes ?? 0}`,
    '',
    '  A razao mede o preco da cascata. Semeie o dobro de simulacoes por usuario',
    '  e rode de novo: se a razao dobrar junto, o custo acompanha o que o usuario',
    '  acumulou, que e o esperado. Se a razao crescer sem o usuario ter acumulado',
    '  mais nada, o custo esta vindo do tamanho das tabelas — e isso e defeito.',
    '',
    '  Cada rodada consome os usuarios que exclui. Semeie de novo antes de repetir.',
    '',
  ].join('\n');

  return { stdout: linhas };
}

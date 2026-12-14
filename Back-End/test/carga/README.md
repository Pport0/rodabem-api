# Testes de carga e estresse (k6)

API, Postgres e gerador de carga dividem a mesma máquina, então nenhuma conclusão sobre capacidade vale aqui. O que estes testes medem é problema algorítmico: custo que cresce com o tamanho da tabela, consulta sem índice, resposta sem teto e recurso que não volta depois do pico.

## Subir a aplicação para a bancada

```bash
cd Back-End
export DATABASE_URL="postgresql://root:root@localhost:5434/rodabem"
export CRYPTO_SECRET="chave-de-bancada-com-32-caracteres-ou-mais"

PORT=3100 npx ts-node test/carga/subir-api.ts
```

`subir-api.ts` sobe a aplicação de verdade — mesmo `AppModule`, mesmo `ValidationPipe`, mesmo filtro de arquivo grande, mesmo banco — trocando apenas o armazenamento de contagem do limitador de requisições.

Sem essa troca não existe rodada de carga: o limitador conta **10 requisições por minuto por IP**, e o k6 sai de um endereço só, então a aplicação inteira enxerga um cliente e a medição vira a do limitador. Mil pessoas de verdade chegam por mil endereços e nenhuma é barrada. Em compensação, o limitador **é** um teto por cliente em produção, e nada medido aqui diz o contrário.

Os scripts apontam para `http://localhost:3100` por padrão; use `-e BASE_URL=...` para mudar.

## Semear

```bash
npx ts-node test/carga/semear.ts 8000     # semeia
npx ts-node test/carga/semear.ts limpar   # remove so os usuarios de carga
```

Usuários de carga têm e-mail terminado em `@carga.local` e senha `senha123`. As credenciais são determinísticas, para o k6 montá-las sem consultar o banco:

```
email     carga<i>@carga.local
telefone  62 + <i> com nove digitos
cpf       derivado de <i>, sempre valido
```

O seed também **grava o aceite do termo vigente** para cada usuário. Usuário criado direto no banco não passa pelo cadastro e portanto não teria aceite; sem isso o middleware responde `403 TERMO_PENDENTE` em quase toda rota autenticada e a rodada mede o bloqueio, não o sistema. Exige um termo ativo — rode `npx ts-node prisma/seed.ts` antes.

Para os cenários de frete, também:

```bash
npx ts-node test/carga/semear-frete.ts 2000 50000   # caminhoes e simulacoes
npx ts-node test/carga/semear-frete.ts limpar
```

## Os scripts

### `login-busca.js`

```bash
k6 run -e USUARIOS=8000 test/carga/login-busca.js
```

Compara login por telefone com login por CPF. Os dois cenários rodam em sequência, nunca em paralelo — competindo por CPU a comparação não valeria nada. O limiar reprova quando o tempo do CPF acompanha o tamanho da tabela.

### `carga.js`

```bash
k6 run test/carga/carga.js
```

Rampa até 30 simultâneos sobre `/users/me`, `/abastecimentos` e `/documentos`, que são as leituras que o aplicativo faz ao abrir. Reprova com mais de 1% de erro ou p95 acima dos limiares por rota.

### `exclusao.js`

```bash
k6 run test/carga/exclusao.js
```

Exclui contas pela API e compara dois grupos, em sequência: quem tem caminhão e simulações contra quem não tem nada. A razão entre os dois mede o preço da cascata. Se ela crescer sem o usuário ter acumulado mais nada, o custo está vindo do tamanho das tabelas, e isso é defeito.

**Cada rodada consome os usuários que exclui.** Semeie de novo antes de repetir, senão o script pede índices que já não existem e aborta.

### `exclusao-escalada.ts`

```bash
BASE_URL=http://localhost:3100 npx ts-node test/carga/exclusao-escalada.ts
VOLUMES=1000,20000,100000,300000 BASE_URL=... npx ts-node test/carga/exclusao-escalada.ts
```

Cria um usuário por volume, conta as linhas no banco e cronometra o `DELETE` pelo HTTP. Responde se o custo da exclusão cresce junto com o que a pessoa acumulou — linear é o esperado — e quanto ela espera na tela no extremo.

### `busca-antt.ts`

```bash
npx ts-node test/carga/busca-antt.ts
```

Mede a consulta da tabela da ANTT direto no banco, com `EXPLAIN ANALYZE`. Não é cenário de k6 porque o único caminho HTTP até ela passa pelo serviço de rotas, que é cota de terceiro.

### `frete.js`

```bash
PORT=3100 npx ts-node -r ./test/carga/duble-ors.cjs test/carga/subir-api.ts   # em outro terminal
k6 run test/carga/frete.js
```

Dois cenários: **escrita** grava simulações com o usuário 0, **leitura** busca o histórico do usuário 1, em quem ninguém escreve. Separados de propósito — com o mesmo usuário a fatia lida cresce durante a rodada e o que se mede vira tamanho de resposta, não tempo de consulta.

A leitura afirma que o histórico vem paginado e que, havendo mais do que cabe numa página, a resposta traz menos que o total. O tamanho da página não é afirmado: fixá-lo travaria uma mudança legítima de limite.

### `estresse.js`

```bash
k6 run -e PICO=500 test/carga/estresse.js
```

Pressiona leitura além do limite. A rampa pode quebrar; é o objetivo. Os limiares que valem são os da recuperação, medida depois que a pressão zera: `erros_recuperacao < 1%` e `tempo_recuperacao p95 < 500 ms`.

### `estresse-frete.js`

```bash
k6 run -e PICO=200 test/carga/estresse-frete.js
```

Mesma preparação do `frete.js`. O `estresse.js` pressiona leitura; este pressiona gravação, que segura conexão por mais tempo. A recuperação é medida na leitura, com o usuário que não recebeu escrita.

## O dublê do serviço de rotas

Os dois cenários de frete exigem `duble-ors.cjs`, carregado com `node -r` antes da aplicação subir. Ele troca o `fetch` global e responde localmente no host do serviço de rotas; a aplicação continua subindo pelo caminho de verdade, com `ValidationPipe` e banco.

Intercepta `api.heigit.org`, que é para onde a aplicação aponta desde a migração de dezembro de 2026, e também o antigo `api.openrouteservice.org`, como rede de segurança caso alguma rota volte a apontar para lá.

Sem ele a rodada estoura a cota: o plano gratuito dá 100 geocodificações por minuto e cada simulação gasta duas.

A trava contra esquecer: toda distância que o dublê devolve termina em `,77` km, e `retornoVazio` dobra o número para `,54`. Os dois scripts conferem a marca e **abortam a rodada** se ela faltar.

## Armadilhas

**O dublê precisa acompanhar o host.** Quando a aplicação migrou do OpenRouteService para a HeiGIT, o dublê continuou interceptando o host antigo e deixou de valer: a chamada passava direto para o serviço real. Trocar o endereço de um serviço externo em produção obriga a conferir o dublê.

**Submétrica por etiqueta só existe com threshold declarado.** `http_req_duration{rota:x}` volta vazia no `handleSummary` sem uma entrada correspondente em `thresholds`.

**`handleSummary` substitui o resumo padrão.** Devolver só as linhas próprias esconde verificações e requisições com erro. Os scripts reimprimem esses números à mão.

**`Trend` não tem `count` nesta versão do k6.** Para contar ocorrências, use `Counter`; ler `.count` de um `Trend` devolve zero em silêncio e o resumo mente.

**Executor que retorna cedo gira em falso.** Com `constant-vus`, uma iteração que desiste logo no começo é repetida milhões de vezes em segundos. Para consumir uma lista finita, use `shared-iterations` e aborte quando acabar.

**Semear com bcrypt por usuário é inviável.** A cifragem é feita uma vez e reaproveitada por todos os usuários de carga.

**`npm run start:prod` aponta para o lugar errado.** O script é `node dist/main` e o `nest build` gera `dist/src/main.js`, porque o programa TypeScript inclui a pasta `prisma`. Usar `node dist/src/main`.

**O banco de carga é o mesmo dos testes e2e.** `clearDatabase` apaga tudo, inclusive os usuários de carga, o termo publicado e a tabela da ANTT. Depois da suíte e2e, rodar `npx ts-node prisma/seed.ts` e semear de novo.

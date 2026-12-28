# SauLena - Entre Nós

Jogo web em tempo real para duas pessoas: uma cria uma sala, a outra entra com o código, e as duas percorrem
**11 níveis de perguntas** (0 a 10) — do humor e da diversão até conversas sobre compromisso e intimidade.
As respostas são dadas em voz alta; quem conduz a vez confirma com **"Resposta concluída"** e a vez passa para o outro.

Quem cria a sala escolhe o **modo de jogo**, que define quantas perguntas a partida tem:

| Modo | Perguntas | Distribuição pelos níveis 0–10 |
| --- | --- | --- |
| Rápido | 18 | 2 nos níveis 0–6, 1 nos níveis 7–10 |
| Equilibrado (predefinido) | 28 | 3 nos níveis 0–5, 2 nos níveis 6–10 |
| Longo | 56 | 6 nos níveis 0–3, 5 nos níveis 4–7, 4 nos níveis 8–10 |

O modo escolhe-se ao criar a sala e pode ser mudado na sala de espera até o jogo começar; o par vê a escolha em tempo real.

## Executar localmente

Requisitos: **Node.js ≥ 22** (testado com o Node 24) e npm 10+. Não é preciso instalar nenhuma base de dados:
localmente o servidor usa um PostgreSQL embutido (PGlite), guardado em `server/data/pglite/`.

```bash
npm install
npm run dev
```

- Frontend: http://localhost:5173 (o Vite reencaminha `/api` e `/socket.io` para o backend)
- Backend: http://localhost:3001

Para jogar com dois dispositivos na mesma rede Wi-Fi, abre no telemóvel o endereço de rede que o Vite mostra
(ex.: `http://192.168.1.20:5173`). Para testar sozinho, usa duas janelas do navegador, uma delas em modo privado,
porque a identidade de cada jogador fica guardada no `localStorage`.

### Produção

O deploy recomendado é gratuito: **Supabase** para a base de dados PostgreSQL e **Render** para o servidor.
O passo a passo está em [docs/DEPLOY.md](docs/DEPLOY.md). Para correr o build de produção localmente:

```bash
npm run build     # compila o cliente (client/dist) e o servidor (server/dist)
npm start         # um único processo serve a API, o WebSocket e o cliente em http://localhost:3001
```

### Variáveis de ambiente (opcionais)

Vê [.env.example](.env.example). Os caminhos relativos partem da pasta `server/`.

| Variável | Predefinição | Descrição |
| --- | --- | --- |
| `PORT` | `3001` | Porta HTTP do servidor |
| `DATABASE_URL` | — | Connection string PostgreSQL (Supabase em produção). Sem ela usa-se o PGlite embutido |
| `DATABASE_SSL` | `true` | TLS na ligação de `DATABASE_URL`; `false` só para um Postgres local |
| `LOCAL_DATABASE_DIR` | `data/pglite` | Pasta da base embutida quando não há `DATABASE_URL` |
| `QUESTIONS_DIR` | `data/questions` | Pasta com os ficheiros `level-XX.json` |
| `GAME_MODES_FILE` | `data/game-modes.json` | Definição dos modos de jogo |
| `CLIENT_DIST_DIR` | `../client/dist` | Build do cliente servido em produção |
| `ROOM_RATE_LIMIT_PER_MINUTE` | `30` | Pedidos por minuto e por IP para criar salas ou entrar nelas |
| `TRUST_PROXY` | `0` | Proxies à frente da app (`1` no Render), para o limite de pedidos ver o IP real |

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor (com recarregamento automático) e cliente em modo de desenvolvimento |
| `npm test` | Testes do servidor e do cliente |
| `npm run typecheck` | Verificação de tipos de todos os pacotes |
| `npm run build` / `npm start` | Build e execução em produção |
| `npm run questions:validate` | Valida o banco de perguntas e lista perguntas parecidas |
| `npm run questions:generate -- --level=3 --count=40` | Gera novas perguntas com IA (ver abaixo) |

## Estrutura

```
shared/   Contratos TypeScript entre cliente e servidor (REST, eventos Socket.IO, estado do jogo)
server/
  src/domain/       Regras puras do jogo (turnos, níveis, sorteio de perguntas) — sem I/O
  src/questions/    Carregamento e validação do banco de perguntas, deteção de duplicadas
  src/persistence/  PostgreSQL: pg (Supabase) ou PGlite (local/testes), migrações e repositório
  src/services/     Casos de uso: criar/entrar na sala, autenticar, iniciar, concluir turno
  src/http/         API REST (Express)
  src/realtime/     Socket.IO: autenticação, presença, sincronização
  data/questions/   Banco de perguntas, um JSON por nível
  data/game-modes.json  Modos de jogo (perguntas por nível em cada modo)
  scripts/          Validação e geração de perguntas
  test/             Testes unitários e de integração
client/
  src/pages/        Início, criar/entrar, sala
  src/components/   Sala de espera, ecrã de jogo, transição de nível, conclusão, UI base
  src/hooks/        useGameRoom — ligação em tempo real, estado e ações
  test/             Testes de componentes e utilitários
docs/ARCHITECTURE.md  Decisões de arquitetura
docs/DEPLOY.md        Deploy gratuito com Supabase + Render
render.yaml           Blueprint do Render
```

## Banco de perguntas

As perguntas estão em `server/data/questions/level-00.json` … `level-10.json`, em **português europeu**, com o
parceiro tratado por "tu":

```json
{
  "level": 0,
  "title": "Humor e diversão",
  "description": "Perguntas engraçadas para rir juntos, explorar diferenças e quebrar o gelo.",
  "questions": [
    { "id": "L0-001", "text": "Onde estão as nossas maiores diferenças?" }
  ]
}
```

- **Banco atual:** 2200 perguntas (200 por nível), escritas por IA com base em abordagens de terapia de casal
  (mapas do amor e reparação de Gottman, vinculação, terapia focada nas emoções, desejo segundo Esther Perel),
  revistas para usar linguagem neutra em género e evitar repetições.
- **Quantas perguntas de cada nível entram numa partida** é decidido pelo modo de jogo, em
  `server/data/game-modes.json`: cada modo tem um nome, uma descrição e uma lista `questionsPerLevel` com um
  número por nível (mínimo 1, para nenhum nível ser saltado). Para acrescentar ou ajustar modos basta editar
  esse ficheiro; o servidor valida-o no arranque contra o banco de perguntas.
- **Acrescentar, editar ou remover** perguntas é só editar o JSON, sem mexer no código. Os IDs seguem o formato
  `L<nível>-<número>` e não devem ser reutilizados. Corre `npm run questions:validate` depois de editar.
- **Validação**, feita no arranque do servidor e nos testes: níveis contínuos a partir de 0, IDs únicos e do
  nível certo, sem textos duplicados e com perguntas suficientes para uma partida. O script de validação também
  aponta perguntas parecidas entre níveis diferentes (`--threshold`, `--strict`).
- **Histórico estável:** o texto de cada pergunta apresentada é copiado para a base de dados, por isso editar ou
  remover perguntas não altera partidas em curso nem o histórico.

### Gerar mais perguntas com IA

A geração acontece **antes** do jogo, nunca durante a partida. O script usa a API da Anthropic
(`claude-opus-5-5`, com saída estruturada), pede perguntas em português europeu e precisa de credenciais
(`ANTHROPIC_API_KEY` ou `ant auth login`):

```bash
npm run questions:generate -- --level=5 --count=40 --dry-run   # só mostra o resultado
npm run questions:generate -- --level=5 --count=40              # acrescenta ao level-05.json
npm run questions:generate -- --all --count=20
```

O script envia ao modelo as perguntas que já existem no nível e descarta localmente as duplicadas e as
demasiado parecidas com qualquer pergunta do banco. Revê o diff antes de fazer commit.

## Regras do jogo implementadas

- Cada sala tem um ID interno (UUID) e um código de 6 caracteres, sem caracteres ambíguos como 0/O e 1/I/L.
- Máximo de 2 participantes; quem não tem o código ou o token da sessão não entra.
- Só quem criou a sala pode escolher o modo de jogo, e só antes de o jogo começar.
- O jogo só começa com os dois ligados; quem faz a primeira pergunta é sorteado.
- Só quem conduz a vez pode concluir a pergunta. Cada conclusão leva o número do turno, por isso cliques duplos ou
  ecrãs desatualizados são rejeitados sem saltar perguntas.
- O nível só sobe quando todas as perguntas previstas para ele foram concluídas; nenhum nível é saltado.
- Nenhuma pergunta se repete na mesma partida (garantido também por uma restrição `UNIQUE` na base de dados).
- **Entre partidas**, o jogo evita repetir perguntas ao mesmo casal. Cada navegador tem um identificador anónimo
  (`saulena:device-id` no `localStorage`), e o servidor junta o histórico dos dois dispositivos da sala. Escolhe
  primeiro perguntas que nenhum dos dois viu; só quando já viram todas as de um nível é que repete, começando
  pelas vistas menos vezes e há mais tempo. Com 200 perguntas por nível, o modo Longo aguenta cerca de 33 partidas
  sem repetições e o Rápido cerca de 100.
- Se o navegador for fechado ou a ligação cair, o progresso fica guardado. Ao voltar, o jogador recupera a sessão
  automaticamente, e o parceiro vê o estado da ligação em tempo real.
- Ao concluir os 11 níveis aparece um ecrã especial com o histórico completo da partida.

## Testes

```bash
npm test
```

- **Servidor (54 testes):** regras do jogo, modos de jogo, validação do banco, criação de salas e entrada nelas, alternância de
  turnos, progressão de níveis, perguntas sem repetição, persistência depois de reiniciar o servidor, e integração
  real por HTTP e WebSocket (sincronização entre dois clientes, desligar e voltar a ligar, vários separadores,
  limite de pedidos, autenticação).
- **Cliente (18 testes):** ecrã de jogo (quem pergunta e quem responde), escolha do modo de jogo, fluxo de entrada na sala, sessão
  local e deteção de transições de nível.

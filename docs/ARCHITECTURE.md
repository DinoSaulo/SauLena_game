# Decisões de arquitetura — SauLena - Entre Nós

## 1. Monorepo com npm workspaces (`shared`, `server`, `client`)

Os contratos de rede (DTOs REST, eventos Socket.IO e `GameStateView`) estão em `shared/` e são importados pelos
dois lados. Se o servidor mudar o formato do estado, o cliente deixa de compilar. O pacote `shared` exporta só
código TypeScript: o Vite compila-o no cliente e o `tsup` empacota-o no servidor.

## 2. Regras do jogo como funções puras (`server/src/domain/gameEngine.ts`)

`startGame` e `completeTurn` recebem o progresso atual e devolvem o seguinte, sem base de dados, rede ou relógio.
A aleatoriedade é injetada (`RandomSource`) para que os testes sejam determinísticos. Os casos de uso
(`RoomService`) limitam-se a orquestrar: carregam o estado, aplicam as regras e gravam o resultado numa transação.

## 3. Socket.IO para tempo real, REST para criar e entrar

Criar uma sala e entrar nela são ações pontuais, que beneficiam de códigos HTTP, limite de pedidos e cURL, por isso
usam REST. Durante a partida, as ações (`game:start` e `turn:complete`) passam pelo WebSocket com *acknowledgements*.
Depois de cada alteração, o servidor envia **o estado completo** (`room:state`) a cada jogador, personalizado com
o lugar dele (`you`), em vez de eventos incrementais. Assim, um cliente que volta a ligar-se fica correto com uma
única mensagem e não há estado divergente para reconciliar.

## 4. PostgreSQL: Supabase em produção, PGlite localmente

A persistência fala com uma interface mínima (`query` e `transaction`) com duas implementações: o driver `pg`
quando há `DATABASE_URL` (Supabase em produção) e o **PGlite**, um PostgreSQL compilado para WebAssembly que corre
dentro do processo, para desenvolvimento e testes. Assim os testes correm contra o mesmo SQL de produção sem
instalar nada. O esquema é aplicado por migrações versionadas (`schema_migrations`), dentro de uma transação
com `pg_advisory_xact_lock`, para que duas instâncias a arrancar ao mesmo tempo não migrem em paralelo.

Ao contrário do SQLite, o PostgreSQL atende pedidos em paralelo. Cada operação que muda uma sala corre numa
transação que começa com `SELECT … FOR UPDATE` sobre a linha da sala: entradas simultâneas e cliques repetidos
ficam em fila, e as verificações (sala cheia, turno certo) são sempre feitas sobre o estado mais recente. No
servidor de sockets, os envios de estado de cada sala também passam por uma fila, para que o último estado
recebido pelos clientes seja sempre o mais recente.

No Supabase, todas as tabelas têm **Row Level Security ativo sem políticas**, o que fecha as APIs públicas do
Supabase (chave `anon`) a estes dados; o servidor liga-se como dono das tabelas e não é afetado. O deploy está
descrito em [DEPLOY.md](DEPLOY.md).

Tabelas:

- `rooms`: código, estado e progresso (nível, perguntas concluídas, número do turno, quem pergunta).
- `players`: lugar 0/1 e o **hash SHA-256** do token do jogador (o token em si nunca é guardado).
- `turns`: uma linha por pergunta apresentada, com cópia do texto. `UNIQUE(room_id, question_id)` impede
  perguntas repetidas na partida, mesmo que haja um erro na aplicação.

O build do servidor usa `removeNodeProtocol: false` no `tsup`, para manter as importações `node:…` intactas.

## 5. Identidade sem contas: um token por jogador

Ao criar uma sala ou entrar nela, o servidor devolve um token aleatório de 256 bits, que o cliente guarda no
`localStorage`. O token autentica o WebSocket e o endpoint de histórico, e permite voltar ao mesmo lugar depois
de recarregar a página ou perder a ligação. Saber o código da sala não basta para alguém se fazer passar por um
jogador. Entrar numa sala cheia é rejeitado, e a criação de salas e a entrada nelas têm limite de pedidos por IP.

## 6. Concorrência otimista nos turnos

O cliente envia o `turnNumber` que tem no ecrã. O servidor exige que esse número seja o turno atual e que quem
conclui seja quem pergunta, e grava com `UPDATE … WHERE turn_number = ?`. Cliques duplos, dois separadores
abertos ou mensagens atrasadas não fazem saltar nem repetir perguntas: recebem `STALE_TURN`, que o cliente ignora
porque o estado novo chega logo a seguir.

## 7. Presença em memória

Saber quem está ligado é estado efémero do processo, por isso fica num contador de sockets por lugar
(`PresenceTracker`), que suporta vários separadores por jogador. Tudo o resto, incluindo o progresso, está na base
de dados. Para escalar para vários processos seria preciso um adaptador do Socket.IO (ex.: Redis) e mover a
presença para lá.

## 8. Banco de perguntas em JSON, gerado antes do jogo

Um ficheiro por nível facilita rever, versionar e editar. A validação corre no arranque e nos testes, por isso um
JSON inválido impede o servidor de arrancar em vez de falhar a meio de uma partida. A geração por IA é um script
offline (`scripts/generate-questions.ts`) que filtra duplicadas e perguntas parecidas antes de gravar; nenhuma
chamada a IA acontece durante o jogo. As perguntas estão em português europeu, com o parceiro tratado por "tu" e
linguagem neutra em género.

## 9. Modos de jogo como dados

A duração da partida não está no código nem nos ficheiros de perguntas: cada modo em `data/game-modes.json`
define quantas perguntas tira de cada nível (`questionsPerLevel`). O motor do jogo recebe o modo da sala e só
sobe de nível quando a quota desse nível é atingida. A sala guarda o `id` do modo (coluna `rooms.mode`, migração
v2); se um modo deixar de existir na configuração, a sala passa a usar o modo predefinido em vez de falhar.
Só o lugar 0 (quem criou a sala) pode mudar o modo, e o `UPDATE` só se aplica enquanto a sala está `waiting`.

## 10. Evitar repetições entre partidas

Sem contas, a ligação entre as partidas de um casal faz-se por um identificador anónimo de dispositivo, criado no
`localStorage` e enviado ao criar ou entrar numa sala (coluna `players.device_id`, migração v3, com índice). A
consulta `questionHistory` junta as perguntas apresentadas em todas as outras salas onde jogou algum dos
dispositivos da sala atual, com o número de vezes e a última data. `pickQuestion` sorteia entre as nunca vistas;
quando já não há nenhuma, fica com as vistas menos vezes e sorteia no quarto mais antigo delas, para que a ordem
não se torne previsível. O identificador é opcional e um valor inválido é ignorado: sem ele, o jogo funciona como
antes, só sem memória entre partidas.

## 11. Experiência

- O tema visual acompanha a profundidade: os níveis vão de um coral solar (nível 0) até um azul noturno (nível 10).
- Quem responde vê a pergunta desfocada (para a ouvir primeiro) e pode revelá-la, o que dá jeito em videochamadas.
- A transição de nível só aparece em mudanças ao vivo; recarregar a página não repete a celebração.

## Limitações conhecidas e próximos passos

- As salas antigas não expiram; uma tarefa de limpeza (ex.: apagar salas sem atividade há 30 dias) seria simples de acrescentar.
- O servidor é um único processo (ver o ponto 7).
- Não há forma de "sair da sala" nem de "mudar de dispositivo" sem o token; levar a sessão para outro aparelho
  exigiria um link de recuperação.

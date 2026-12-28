# Deploy gratuito: Supabase (base de dados) + Render (servidor)

O SauLena - Entre Nós precisa de um processo Node.js sempre ligado, por causa do Socket.IO. O Supabase gratuito
não corre servidores Node (as Edge Functions são de curta duração), por isso o deploy divide-se assim:

| Peça | Serviço | O que faz |
| --- | --- | --- |
| Base de dados | **Supabase** (PostgreSQL) | Salas, jogadores, progresso e histórico de perguntas |
| Servidor + site | **Render** (web service grátis) | API REST, WebSocket e o frontend compilado, tudo no mesmo endereço |

Não é preciso criar tabelas à mão: o servidor aplica as migrações sozinho no primeiro arranque.

## 1. Supabase

1. Cria uma conta em <https://supabase.com> e um projeto novo (**New project**).
   - Escolhe uma região perto de ti e dos jogadores (ex.: *Central EU (Frankfurt)*).
   - Guarda a **Database password** que definires; vais precisar dela já a seguir.
2. No projeto, carrega em **Connect** (barra de topo) e escolhe a ligação **Session pooler**.
   Copia a connection string, que tem este formato:

   ```
   postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```

   - Substitui `[YOUR-PASSWORD]` pela password da base de dados. Se a password tiver caracteres especiais
     (`@`, `#`, `/`, `:`…), codifica-os em URL (ex.: `@` → `%40`), ou gera uma password só com letras e números.
   - **Usa o Session pooler e não a "Direct connection".** No plano gratuito, a ligação direta só funciona
     por IPv6, e o Render só liga por IPv4.
3. Pronto. Não precisas de mexer no Table Editor nem no SQL Editor.

### Segurança

Todas as tabelas são criadas com **Row Level Security ativo e sem políticas**. Isto bloqueia as APIs públicas
do Supabase (REST/GraphQL com a chave `anon`), que de outra forma deixariam qualquer pessoa ler as salas. O
servidor liga-se como `postgres`, o dono das tabelas, e não é afetado. No Table Editor vais ver o aviso
"RLS enabled, no policies": é o esperado. **Não acrescentes políticas** a não ser que saibas porquê.

Nunca faças commit da connection string: ela só existe nas variáveis de ambiente do Render.

## 2. Render

1. Faz push do projeto para um repositório no GitHub (ou GitLab).
2. Em <https://render.com>, cria uma conta e escolhe **New → Blueprint**. Liga o repositório: o Render lê o
   ficheiro [`render.yaml`](../render.yaml) da raiz e propõe um web service chamado `saulena-entre-nos`.
3. Quando pedir **DATABASE_URL**, cola a connection string do Supabase do passo 1.
4. Antes de aplicar, confirma a região do serviço: o `render.yaml` usa `frankfurt`; muda-a para a mais próxima
   do teu projeto Supabase se for preciso.
5. Carrega em **Apply**. O primeiro build demora uns minutos (`npm ci --include=dev && npm run build`).
6. Quando terminar, abre o endereço `https://<nome>.onrender.com`. Para confirmar que está tudo bem:
   - `https://<nome>.onrender.com/api/health` devolve `{"ok":true}`;
   - nos logs do Render aparece `[server] database: PostgreSQL (DATABASE_URL)`;
   - no Supabase, em **Table Editor**, aparecem as tabelas `rooms`, `players`, `turns` e `schema_migrations`.

Se preferires criar o serviço à mão (**New → Web Service**), usa as mesmas definições do `render.yaml`:

| Campo | Valor |
| --- | --- |
| Runtime | Node |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Variáveis | `NODE_VERSION=24`, `NODE_ENV=production`, `TRUST_PROXY=1`, `DATABASE_URL=<Supabase>` |

A partir daí, cada push para o ramo principal faz um novo deploy automaticamente.

## 3. Limites do plano gratuito

Estes eram os limites quando este guia foi escrito; confirma nas páginas de preços do Render e do Supabase.

- **Render:** o serviço adormece após ~15 minutos sem visitas. O primeiro acesso depois disso pode demorar
  até cerca de 1 minuto a acordar; durante um jogo, a ligação ativa mantém-no acordado. As horas grátis
  mensais chegam para um serviço ligado o mês inteiro.
- **Supabase:** 500 MB de base de dados (sobra para muitos milhares de partidas). Um projeto **sem atividade
  durante uma semana é pausado**; reativa-o em *Project settings → Restore project*. Os dados não se perdem.

## Problemas comuns

| Sintoma nos logs do Render | Causa e solução |
| --- | --- |
| `ENETUNREACH` ou `connect ... 2a05:...` (endereço IPv6) | Estás a usar a *Direct connection*. Troca pela **Session pooler**. |
| `password authentication failed` | Password errada ou com caracteres especiais por codificar na URL. |
| `DATABASE_URL is not set: using the embedded database` | Falta a variável no Render. Sem ela os dados perdem-se a cada reinício. |
| `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` | Falta `TRUST_PROXY=1`. |
| O site demora muito a abrir à primeira | É o Render a acordar o serviço gratuito. Espera e recarrega. |

## Desenvolvimento local

Localmente não precisas do Supabase: sem `DATABASE_URL`, o servidor usa um PostgreSQL embutido (PGlite)
guardado em `server/data/pglite/`. Para testar contra o Supabase a partir do teu computador, define
`DATABASE_URL` no terminal antes de `npm run dev`.

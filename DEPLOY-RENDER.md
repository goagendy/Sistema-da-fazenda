# Publicação gratuita: Render Free + Neon Free

Escolha do proprietário em 04/11/2026: somente planos gratuitos. O proprietário já tem conta Render; ainda precisa criar a conta Neon. Nenhum serviço pago, push, banco remoto ou deploy foi realizado nesta preparação.

## Dados e disponibilidade

O Render Free suspende o servidor após 15 minutos sem acesso e o inicia novamente na próxima visita. Isso não apaga os dados do PostgreSQL externo. O filesystem do Render é efêmero: jamais guardar o banco ou os únicos backups dentro do serviço web.

O Neon Free oferece atualmente 1 GB de armazenamento e 100 CU-horas de processamento por projeto/mês, sem prazo fixo de teste. O processamento pode suspender após 5 minutos de inatividade e retoma sob demanda. O armazenamento é separado do processamento. Se a franquia acabar, o acesso pode ser suspenso até renovar ou fazer upgrade; não habilitar upgrade pago sem autorização.

Nenhuma hospedagem gratuita garante impossibilidade absoluta de perda de dados. Manter cópias externas e testar restauração continua necessário. Não excluir o projeto Neon, não recriar o banco para publicar novas versões e preservar `DATABASE_URL` entre deploys.

Fontes oficiais: [limites do Render](https://render.com/docs/free), [Neon Free e franquias](https://neon.com/pricing). O banco gratuito do próprio Render expira após 30 dias e não será usado.

## Próxima ação do proprietário

1. Criar uma conta no [Neon](https://console.neon.tech/signup), podendo entrar com a conta GitHub.
2. Escolher **Free**, criar o projeto `fazenda-alto-alegre` e uma região próxima à escolhida no Render. Preferir PostgreSQL 16 para compatibilidade com o `pg_dump` instalado localmente; se escolher versão superior, usar ferramentas de backup dessa versão ou mais novas.
3. Guardar a connection string PostgreSQL exibida em **Connect**, com TLS. Ela contém senha: não enviar por chat nem colocar em arquivos versionados.
4. Quando o web service do Render for configurado, cadastrar essa conexão como variável secreta `DATABASE_URL`. A conexão local não deve ser substituída automaticamente: desenvolvimento e produção são bancos separados.

## Preparação do repositório e serviço

Ainda não há remoto Git configurado. Criar/selecionar o repositório privado, revisar os arquivos, fazer commit e push apenas na etapa de publicação. `.env`, `.local-db`, backups e credenciais são ignorados.

Configurações preparadas em `render.yaml`:

| Campo | Valor |
| --- | --- |
| Tipo | Web Service Node.js |
| Plano | Free |
| Versão Node.js | 24 |
| Instalação | `npm ci --omit=dev` |
| Inicialização | `npm start` |
| Health Check Path | `/live` |
| NODE_ENV | `production` |
| LOCAL_POSTGRES | `0` |
| DATABASE_URL | Connection string Neon, secreta |
| JWT_SECRET | Chave aleatória forte e estável, secreta |
| SEED_USERNAME | `admin` |
| SEED_PASSWORD | Senha inicial exclusiva, secreta |

O endpoint `/live` verifica o processo sem consultar PostgreSQL. Isso evita que o monitoramento frequente mantenha o Neon acordado e gaste a franquia gratuita. `/health` verifica o banco e deve ser usado para diagnóstico pontual, sem monitoramento periódico. A aplicação continua preparando o schema antes de atender requisições. Não configurar pings artificiais para impedir suspensão.

O seed cria apenas usuário/categorias e preserva movimentações existentes. Depois de criar o primeiro acesso, remover `SEED_USERNAME` e `SEED_PASSWORD` do Render. Preservar `JWT_SECRET`. Se houver um serviço existente, configurar esse mesmo serviço em vez de criar outro desnecessariamente. Não selecionar plano Starter ou outro plano pago.

## Dados locais e backups

### Recuperar login sem apagar os lançamentos

Se aparecer “Usuário ou senha inválidos”, configure em Render → Environment:

- `SEED_USERNAME=admin` (ou o nome exato do usuário já cadastrado).
- `SEED_PASSWORD`: a senha desejada, exclusiva, com 12 a 200 caracteres.
- `RESET_ADMIN_PASSWORD=1`.

Salve e publique o commit que oferece essa recuperação ou uma versão posterior. Na inicialização, a aplicação redefine somente a senha do usuário configurado, revoga suas sessões antigas e preserva dados financeiros. Sem a flag, o seed continua preservando senhas existentes. Repetir com a mesma senha não revoga novamente as sessões. Após entrar, remova `RESET_ADMIN_PASSWORD` do Render. Não compartilhe a senha por chat. Se o Render exigir aguardar pelo limite de tentativas, espere os 15 minutos informados.

Antes de publicar, decidir entre iniciar o banco remoto vazio ou migrar os dados locais. Para migrar, fazer dump, restaurar no Neon com ferramentas compatíveis e conferir contagens/totais. Não sobrescrever um banco remoto que já tenha dados.

O comando `npm run db:backup` faz backup da conexão do `.env` local. Para backup do banco remoto, manter a conexão em `.env.production` (ignorado pelo Git), com `DATABASE_URL`, `PG_DUMP_PATH` se necessário e parâmetros de TLS exigidos pelo provedor, e executar:

```sh
node --env-file=.env.production scripts/backup.js
```

O dump fica em `artifacts/`. Copiar os backups para armazenamento externo protegido: uma cópia apenas no computador ou no Render não cobre todas as falhas. Depois de conectar as contas, definir a rotina gratuita de backups e confirmar a primeira restauração antes de considerar a publicação concluída.

## Conferência final após publicar

Testar HTTPS, login/logout, movimentações, relatórios e `/health`; publicar uma nova versão e confirmar que os dados permanecem; esperar a suspensão do Render e testar a retomada; confirmar o monitoramento em `/live`, o uso do Neon e a recuperação do backup. O computador pessoal não precisa ficar ligado para o sistema hospedado funcionar, mas backups feitos por ele dependem de ele estar ligado.

# Revisão técnica e funcional — Fazenda Alto Alegre

Data: 04/11/2026. Projeto existente preservado. Nenhum push, deploy ou serviço externo foi criado.

## Preparação gratuita escolhida para publicação

O proprietário escolheu **Render Free + Neon Free**, aceitando suspensão por inatividade. O `render.yaml` mantém `plan: free` e agora usa `/live`, sem consulta ao banco, para não consumir continuamente a franquia do Neon. `/health` continua verificando PostgreSQL para diagnóstico. Os 17 testes passaram após esse ajuste, inclusive a verificação de que `/live` continua respondendo quando a consulta do banco falha.

Não foi contratado plano pago. O proprietário já possui conta Render e precisa criar conta Neon. Ainda faltam projeto PostgreSQL remoto, conexão protegida no Render, repositório remoto, publicação e backup externo validado. O guia atual está em `DEPLOY-RENDER.md`. Os registros seguintes são históricos da revisão local.

## Atualização: ambiente local disponível

A indisponibilidade local identificada na revisão inicial foi resolvida. O sistema está configurado para PostgreSQL persistente em `127.0.0.1:5432/fazenda_alto_alegre`, com dados próprios em `.local-db/data`, autenticação SCRAM e acesso restrito a esta máquina. O banco de testes anterior não foi reutilizado como banco de uso normal. A configuração anterior foi preservada em `.env.before-local-*` e os arquivos locais estão ignorados pelo Git.

O `npm start` agora inicia automaticamente o PostgreSQL local configurado antes de iniciar o servidor web. Essa preparação não executa em produção. Comandos disponíveis: `npm run local:setup`, `npm run local:db:start` e `npm run local:db:stop`. Não foi instalado serviço do Windows; após reiniciar o computador, execute `npm start`.

Servidor iniciado em `http://localhost:3000`, com `/health` aprovado. Login e logout reais, APIs financeiras, gravação, leitura, edição e exclusão foram validados na conexão de uso normal com `node scripts/verify-local.cjs`; a movimentação artificial criada pelo verificador foi removida. O usuário PostgreSQL `fazenda_app` não é superusuário e não pode criar bancos. Login da aplicação: `admin`; senha exclusiva no campo `SEED_PASSWORD` do `.env`.

O restante do relatório registra a revisão inicial. As observações sobre conexão local recusada abaixo são históricas; a configuração de produção e a comparação visual com a referência original continuam pendentes.

Verificações adicionais concluídas: os 17 testes passaram novamente no cluster local com banco de testes separado; o PostgreSQL foi desligado e reiniciado pelo inicializador local, seguido de nova aprovação do health, login e CRUD. Um backup do banco local foi gerado em `artifacts/`. O banco e o servidor web foram mantidos ativos ao concluir esta configuração.

## Resultado comprovado

Suíte automatizada: **17 testes aprovados, 0 falhas, 0 ignorados**. Execução com Node.js 24.15.0, PostgreSQL 16 real e Chrome headless instalado. Evidência local em `artifacts/test-report.txt`; capturas em `artifacts/dashboard-desktop.png` e `artifacts/dashboard-mobile.png`. Esses arquivos são locais e estão ignorados no Git.

| Área | Verificação realizada | Resultado |
| --- | --- | --- |
| Inicialização | Schema, usuário inicial e servidor HTTP em porta dinâmica | Aprovado com banco de teste |
| Health | 200 com conexão; 503 com indisponibilidade simulada | Aprovado |
| Autenticação | Login inválido/válido, cookie, Bearer, sessão e token expirado | Aprovado |
| Logout | Revogação de token no servidor e rejeição do cookie antigo | Aprovado |
| Movimentações | Criação, consulta, edição, exclusão e validação de campos | Aprovado |
| Períodos | Mês/ano, intervalo de datas, ano inteiro, datas inválidas e bissextos | Aprovado |
| Caixa | Receitas/despesas pagas, saldo, pendências separadas e cancelamentos excluídos | Aprovado |
| Dashboard | Formulário de lançamento, atualização, três gráficos reais e série de 12 meses | Aprovado no navegador |
| Relatórios | Totais por mês/categoria, CSV e download no navegador | Aprovado |
| Contas | Pendências, atraso, baixa e rejeição de baixa repetida | Aprovado |
| Planejamento | Orçamentos, gasto realizado, metas, projeções e formulários no navegador | Aprovado |
| Conversão de projeções | Duas requisições concorrentes geram apenas uma despesa | Aprovado |
| Resultados | Comparativo anual com ano selecionado | Aprovado |
| Isolamento | Outro usuário não consulta, altera ou exclui a movimentação | Aprovado |
| Validação e proteção | SQL injection, origem externa, HTML em descrição e limite de login | Aprovado nos casos testados |
| Falhas assíncronas | Erro de consulta retorna JSON e servidor continua respondendo | Aprovado |
| Persistência | Reinício do servidor e repetição do seed preservam contagem, soma e movimentação editada | Aprovado |
| Layout | 1440×1000 e 390×844, navegação exclusiva por página, menu mobile e ausência de rolagem horizontal | Aprovado |
| Backup | `pg_dump` pelo script e `pg_restore` em outro banco, comparação dos registros e valores | Aprovado com dados artificiais |

Comandos de teste usados no PowerShell:

```powershell
$env:TEST_DATABASE_URL='postgres://postgres@127.0.0.1:55432/fazenda_review_test'
$env:TEST_BROWSER='1'
npm test
node scripts/verify-backup.cjs
npm audit --json --cache .npm-cache
```

O banco de teste usou autenticação local sem senha, apenas na interface `127.0.0.1`, em cluster isolado `.local-pg/`. Isso não é configuração para produção. A suíte cria schemas aleatórios e os remove ao terminar. A verificação de backup cria e remove bancos temporários próprios, preservando o banco indicado na variável. O cluster de teste foi desligado ao concluir o trabalho.

## Erros corrigidos

- O seed apagava todas as movimentações, metas e despesas projetadas. Foi substituído por preparação idempotente de usuário/categorias, sem apagar ou substituir dados financeiros nem redefinir senhas existentes.
- O servidor aceitava requisições antes de preparar o banco e apenas registrava falhas de preparação. Agora só atende depois da preparação bem-sucedida e encerra com erro se ela falhar.
- A chave JWT tinha fallback conhecido; havia senha inicial padrão exposta na tela. A chave forte tornou-se obrigatória e o primeiro usuário exige senha exclusiva.
- Logout apenas removia o cookie; tokens antigos continuavam válidos. As sessões agora são persistidas e revogadas no PostgreSQL.
- O frontend armazenava token em localStorage. Agora usa cookie HttpOnly, SameSite Strict e Secure em produção.
- A função de escape de texto não escapava HTML corretamente. Foi corrigida, os eventos inline foram removidos e CSP passou a bloquear scripts inline.
- Diversas rotas de planejamento podiam rejeitar promises sem tratamento no Express 4. Agora os erros seguem o tratamento JSON central.
- Valores NUMERIC chegavam como texto ao frontend; datas DATE podiam ser convertidas por fuso e séries mensais usavam objetos Date. Os valores e datas agora são normalizados e as chaves mensais usam `YYYY-MM`.
- A edição dependia de uma segunda consulta limitada aos primeiros 100 registros. O cache agora usa os próprios registros da página exibida; a consulta duplicada foi removida.
- A baixa de contas tentava editar com dados incompletos e procurar a conta apenas nas primeiras 100 pendências. Agora há uma operação autenticada específica e idempotente.
- Transações ignoravam os filtros globais de período; comparativos anuais e séries podiam incluir meses posteriores ao filtro. Os limites e comparativos foram corrigidos.
- Os totais de caixa misturavam pendências com pagamentos. Dashboard, relatórios, resultados e gasto dos orçamentos passaram a considerar apenas pagamentos.
- A conversão de projeção podia duplicar lançamentos ou deixar registros inconsistentes se uma das requisições falhasse. Agora ocorre numa única transação com bloqueio de linha.
- As páginas não tinham CSS para alternar a visibilidade; o atributo `hidden` podia ser sobreposto pelo layout. As regras foram corrigidas, assim como contenção dos gráficos, modal, campos e menu mobile.
- O dashboard não permitia iniciar lançamento financeiro. Adicionado acesso ao formulário funcional existente, com atualização após salvar.
- O favicon e a referência vetorial da vaca estavam ausentes/quebrados. Foram corrigidos sem substituir componentes por imagens estáticas.
- O Blueprint criava banco gratuito com expiração. Agora recebe `DATABASE_URL` de banco persistente e não provisiona banco ou serviço pago.

## Segurança e desempenho

Auditoria npm final incluindo a dependência de testes: **0 vulnerabilidades conhecidas**, em 106 dependências contabilizadas pelo audit. Isso não equivale a auditoria de segurança independente.

Rotas financeiras autenticadas e filtradas por usuário; consultas parametrizadas inclusive na paginação; limite de tentativas de login; validação de IDs, datas, valores, status, forma de pagamento e categoria compatível. Sessões revogáveis, headers de proteção, bloqueio de origem externa nas operações de escrita e verificação de certificado em conexões TLS configuradas. `.env`, backups, dados PostgreSQL e artefatos não são versionados. A chave JWT configurada localmente atende ao requisito de comprimento; seu conteúdo não foi exposto nem alterado.

Todas as dependências de produção atuais são utilizadas. `playwright-core` fica somente em desenvolvimento e é excluído pela instalação do Render. Pool reduzido a cinco conexões, timeouts de conexão/consulta, índice composto por usuário/data, cache de edição sem requisição duplicada, paginação visual limitada e gráficos destruídos antes da recriação. Não foi executado teste de carga, nem medido consumo de memória em produção. Relatórios extensos ainda carregam o período solicitado em memória.

Categorias são compartilhadas por todos os usuários autenticados; dados financeiros e planejamento são isolados. Não existe cadastro público ou fluxo de recuperação de senha. Senhas de usuários preexistentes no banco original não foram auditadas, pois ele está inacessível.

## PostgreSQL e infraestrutura

- **Conexão original:** `.env` aponta para `localhost:5432/fazenda_alto_alegre`; conexão recusada (`ECONNREFUSED`). `npm start` foi executado nessa configuração e encerrou corretamente com erro. O `.env` foi preservado.
- **Conexão de teste:** PostgreSQL 16 em `127.0.0.1:55432/fazenda_review_test`, isolado. Leitura, gravação, filtros, agregações, transações, sessões, reinício, seed, exportação e restauração foram comprovados.
- **Produção:** não há conexão de produção validada. Configure e teste um PostgreSQL persistente antes de publicar. O ambiente local também não tem senha inicial de seed configurada; forneça-a apenas se for criar o primeiro usuário em banco novo.
- **Retenção:** deploys devem usar a mesma conexão de banco. As rotinas da aplicação não apagam dados no deploy, mas a continuidade depende da retenção do provedor, backup externo e teste periódico de restauração.

O [PostgreSQL gratuito do Render](https://render.com/docs/free) expira após 30 dias e não oferece backups. O `render.yaml` foi alterado para não depender desse banco. Nenhum plano pago foi contratado.

## GitHub e Render

Git local inicializado na branch `main`, arquivos preparados no índice e credenciais/dados locais ignorados. Não foi criado commit, remoto nem realizado push. GitHub Actions foi configurado para PostgreSQL real e Chrome headless, mas ainda não executado remotamente.

`package.json`, lockfile, `.gitignore`, `.env.example` e `render.yaml` revisados. Instalação usa `npm ci --omit=dev`; inicialização usa `npm start`; Node.js 24 e health check `/health` configurados. Preparação do código concluída; publicação depende da configuração das variáveis e de banco persistente. Credenciais, TLS, proxy, cookies Secure e funcionamento no ambiente Render real permanecem sem validação de produção.

## Pendências explícitas

1. Disponibilizar a conexão PostgreSQL de uso normal ou produção e configurar o primeiro acesso em banco novo.
2. Fornecer a referência visual original para comparação exata; só foi possível preservar e revisar a identidade visual existente.
3. Validar a infraestrutura Render real, incluindo TLS, cookies Secure, retenção e backups externos, após uma publicação autorizada.
4. Executar o workflow no GitHub depois de commit/push autorizados.
5. Fazer teste de carga se houver volume elevado de movimentações e relatórios. Não houve teste de restauração de dados reais do proprietário, apenas fixtures artificiais.

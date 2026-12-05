# Sintonia

Check-in diário de casal em português do Brasil. A versão conectada usa uma PWA com HTML, CSS e JavaScript, Supabase Auth, Realtime e Postgres. O pacote também acompanha uma demonstração independente com dois perfis fictícios para experimentar as telas.

## Como usar depois de publicar

1. Abra o mesmo endereço em cada celular. Use o código pessoal que cada pessoa recebeu, escolha **Entrar com Google** quando habilitado ou peça uma mensagem de acesso por e-mail. Guarde o código pessoal em local seguro para usar ao trocar de aparelho.
2. Uma pessoa cria o espaço e compartilha o convite em privado. A outra toca em **Usar convite**. O código funciona uma vez e vence em 24 horas.
3. Em **Hoje**, salve o check-in. Os controles para compartilhar o estado e o recado começam desligados.
4. Em **Nós dois**, vocês veem apenas as escolhas em comum, o estado que cada um compartilhou e os sinais que enviaram.
5. Em **Ajustes**, cada pessoa pode ativar os avisos neste aparelho, escolher quais quer receber e definir um PIN.

As escolhas são confirmadas uma vez por dia. Qualquer pessoa pode retirar suas escolhas depois de salvar. A primeira seleção é fixa para que alguém não consiga testar as opções uma a uma para descobrir as preferências privadas do outro. Humor, energia, semáforo e recado continuam editáveis. **Hoje não, e está tudo bem** retira as escolhas e oferece um recado opcional. A pausa em si é privada. O dia, o histórico e os horários de lembretes seguem o horário de Brasília.

O resumo da noite abre **Nós dois**. A tela de bloqueio do sistema recebe uma frase genérica, sem apelidos, respostas ou escolhas. Os sinais aparecem no app via Realtime e entram na fila de push para o próximo ciclo do servidor. O aplicativo também atualiza os dados ao voltar para a tela.

## Preparar o Supabase

Use Node.js 22 ou superior para montar o front-end. Use um projeto Supabase próprio para o Sintonia e mantenha só as pessoas que administram o app na equipe do projeto.

1. Crie o projeto, guarde o **Project URL**, o **Project ref** e a **Publishable key**. Deixe a Data API habilitada para `public`. Mantenha `sintonia_private` fora dos schemas expostos.
2. No painel de **Authentication**, habilite o provedor de e-mail e a confirmação por e-mail. Os modelos padrão enviam links. Configure o SMTP do seu provedor para entregar a caixas de e-mail comuns. Para enviar códigos, use em **Confirm sign up** e **Magic link** um modelo como `<p>Seu código do Sintonia é <strong>{{ .Token }}</strong>.</p>`.
3. No **URL Configuration**, informe a URL final do Pages, incluindo a barra no fim, como **Site URL** e **Redirect URL**. Execute as migrações na ordem dos nomes. Também é possível colar cada arquivo da pasta `supabase/migrations/` no SQL Editor e executar uma vez em um projeto novo.

```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push --remote
```

A publicação Realtime usa somente `public.sintonia_events`. Verifique no painel do banco se a tabela está na publicação `supabase_realtime`. Ela envia um identificador de revisão por destinatário. Os registros do casal ficam em tabelas privadas. A função `sintonia_snapshot()` monta a resposta autorizada no servidor.

- [Login sem senha por e-mail](https://supabase.com/docs/guides/auth/auth-email-passwordless)
- [Como configurar SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [RLS no Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

### Ativar a entrada com Google

1. Crie um cliente OAuth do tipo **Aplicativo da Web** na Google Auth Platform. Em **URIs de redirecionamento autorizados**, adicione o callback exibido em **Authentication → Sign In / Providers → Google** no Supabase.
2. Cadastre o ID e o segredo do cliente somente no provedor Google do Supabase. Configure a URL publicada do Sintonia em **Site URL** e **Redirect URLs**.
3. Defina a variável pública `SINTONIA_GOOGLE_SIGN_IN` como `true` e execute a publicação. O app usa o fluxo PKCE no mesmo navegador.

## Ativar Web Push e a rotina de lembretes

1. Gere o par VAPID e um token para a rotina. Faça isso no seu computador e guarde a saída em local privado.

```bash
node scripts/push-keys.mjs
```

2. Em **Edge Functions → Secrets**, cadastre as variáveis abaixo.

| Variável | Valor |
| --- | --- |
| `VAPID_SUBJECT` | `mailto:` com seu e-mail de contato |
| `VAPID_PUBLIC_KEY` | Chave pública gerada |
| `VAPID_PRIVATE_KEY` | Chave privada gerada |
| `SINTONIA_CRON_TOKEN` | Token aleatório gerado |

3. Publique a função. Ela valida por conta própria o token do Cron. A variável de serviço é fornecida pelo Supabase no ambiente da função.

```bash
npx supabase functions deploy sintonia-push --use-api --no-verify-jwt
```

4. No **Vault** do mesmo projeto, crie `sintonia_project_url` com a URL-base do projeto e `sintonia_cron_token` com o mesmo token cadastrado na função. Execute `supabase/setup/schedule-push.sql` no SQL Editor. O Cron chama a função a cada minuto. Em **Integrations → Cron**, verifique a execução de `sintonia-push`. Em **Edge Functions**, confirme que as chamadas da rotina retornam `200`.
5. Cada pessoa abre **Ajustes**, ativa o push no próprio aparelho e escolhe as preferências. No iPhone, adicione o app à Tela de Início pelo Safari, abra o ícone instalado e só então toque para autorizar notificações. No Android, use um navegador com suporte a Web Push.

O cron tem uma janela de 15 minutos para enfileirar lembretes agendados no mesmo dia. O serviço do navegador decide o momento da entrega. O app controla inscrições expiradas, retenta falhas transitórias e omite conteúdos dos recados e da sintonia no push.

- [Agendar Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)
- [Vault](https://supabase.com/docs/guides/database/vault)
- [Web Push no iPhone](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

## Publicar no GitHub Pages

1. Envie o conteúdo da pasta `sintonia` para a raiz de um repositório na branch `main`, incluindo `.github/workflows/pages.yml`. Use uma origem HTTPS dedicada para o Sintonia quando houver outros sites sob controle diferente. Repositórios Pages de um mesmo perfil podem compartilhar a origem `github.io`.
2. Nas configurações do repositório, abra **Actions → General** e permita a execução das ações padrão do GitHub, se estiverem bloqueadas. Em **Secrets and variables → Actions → Variables**, crie as três variáveis abaixo.

| Variável | Valor |
| --- | --- |
| `SINTONIA_SUPABASE_URL` | URL do projeto Supabase |
| `SINTONIA_SUPABASE_PUBLISHABLE_KEY` | Chave `sb_publishable_…` ou a chave legada `anon` |
| `SINTONIA_VAPID_PUBLIC_KEY` | A mesma chave VAPID pública cadastrada na função |

3. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions** como origem. Na aba **Actions**, execute **Publicar Sintonia** se o fluxo ainda não estiver rodando. O job de publicação indica a URL final.
4. Abra a URL em HTTPS e faça o teste com duas contas antes de usar recados pessoais. No Pages, os arquivos do front-end são públicos. Os registros e as funções protegidas exigem autenticação no Supabase.

O diretório `dist/` é gerado no deploy. O build rejeita chaves de serviço no front-end. Nenhum token do Cron, senha do banco ou VAPID privado pertence às variáveis do Pages.

[Fluxo de publicação do GitHub Pages](https://docs.github.com/pt/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

### Rodar no computador

```bash
npm ci
npm test
npm run build -- --demo
```

Abra `Sintonia-Demonstracao.html` no navegador e use **Trocar pessoa** para alternar entre os perfis fictícios. Os registros da demonstração somem ao fechar ou recarregar a página.

Para conectar o front-end a um projeto de teste, copie `.env.example` para `.env.local`, preencha os três campos e rode:

```bash
node --env-file=.env.local scripts/build.mjs
npm run dev
```

Abra `http://127.0.0.1:4173/`. O service worker guarda somente arquivos públicos da interface. Os check-ins conectados exigem internet.

## Checklist de segurança e de publicação

- [ ] Use duas contas distintas e uma terceira conta isolada para verificar o pareamento e o acesso ao banco. Envie o convite por canal privado.
- [ ] Confirme que `sintonia_private` está fora da Data API e da publicação Realtime. Na publicação, mantenha apenas `public.sintonia_events` para o Sintonia.
- [ ] Marque **Romance** em um aparelho e veja que a opção não aparece no outro. Em seguida marque nos dois e confirme a revelação. Retire a escolha de um lado e confirme que ela some.
- [ ] Deixe humor e recado privados e verifique que a visão do outro aparelho não muda. Ative o compartilhamento explicitamente e confira os dados enviados.
- [ ] Envie um sinal com o app fechado no aparelho de destino. Verifique também o lembrete e o resumo em horários próximos antes de configurar os horários de uso.
- [ ] Ative o PIN, feche o app e reabra para confirmar o bloqueio. Use **Apagar tudo** apenas com registros fictícios para verificar que o par, as cápsulas e os check-ins desaparecem dos dois lados.
- [ ] Revise os membros administrativos, os segredos e as políticas de backup do projeto. Guarde as chaves privadas no Supabase e deixe as caixas de e-mail protegidas.

O PIN protege a sessão local no navegador. Com o PIN ativo, os tokens persistidos no aparelho são cifrados, e a interface bloqueia após cinco minutos sem uso. O Supabase continua sendo o provedor dos dados e os administradores do projeto têm acesso ao banco. A solução usa TLS e controle de acesso no servidor. **Apagar tudo** exclui os dados ativos do casal e desfaz o pareamento. Os dois acessos de e-mail permanecem disponíveis, e os backups do provedor seguem a sua política de retenção.

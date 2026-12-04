-- Execute depois de criar sintonia_project_url e sintonia_cron_token no Vault
-- e publicar a Edge Function. A rotina não expõe o token no SQL do job.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'sintonia-push', '* * * * *',
  $job$
  select net.http_post(
    url := rtrim(project.decrypted_secret, '/') || '/functions/v1/sintonia-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'X-Sintonia-Cron', token.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 35000
  )
  from vault.decrypted_secrets project
  cross join vault.decrypted_secrets token
  where project.name = 'sintonia_project_url' and token.name = 'sintonia_cron_token';
  $job$
);

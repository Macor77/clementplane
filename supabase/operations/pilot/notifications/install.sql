-- Operator only. Run after the worker deployment, with notifications disabled.
-- Pass the verified project reference as a local GUC inside the transaction.
-- Installs no secret, consumes no pending request and sends no e-mail.
do $install$
declare
  project text := current_setting('clementplane.pilot_project_ref',true);
  origin text := 'https://'||project||'.supabase.co/functions/v1/';
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if project is null or project !~ '^[a-z]{20}$'
     or not exists(select from vault.decrypted_secrets where name='calendar_worker_url'
       and starts_with(decrypted_secret,origin))
     or not exists(select from vault.decrypted_secrets where name='calendar_worker_secret'
       and length(decrypted_secret)>=20)
     or not exists(select from trainer_billing.pilot_control where singleton and not notifications_enabled)
     or exists(select from cron.job where jobname='clementplane-billing-access-notices')
    then raise exception 'PILOT_CHECK_INSTALLATION'; end if;

  perform cron.schedule('clementplane-billing-access-notices','* * * * *',format($task$
    select net.http_post(
      url := %L,
      headers := jsonb_build_object('Content-Type','application/json','X-Calendar-Worker-Secret',
                 (select decrypted_secret from vault.decrypted_secrets where name='calendar_worker_secret')),
      body := '{}'::jsonb,
      timeout_milliseconds := 45000
    ) where exists(select from trainer_billing.pilot_control where enabled and notifications_enabled)
      and exists(select from trainer_billing.access_notices where
        (status='pending' and due_at<=now()) or (status='sending' and started_at<now()-interval '5 minutes')
        or finished_at<now()-interval '30 days');
  $task$,origin||'billing-access-notify'));
end $install$;

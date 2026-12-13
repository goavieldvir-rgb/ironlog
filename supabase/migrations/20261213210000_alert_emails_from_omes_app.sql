-- Alert emails to the owner now come from the app's own address.
--
-- omes.app is a verified sending domain in Resend (SPF and DKIM records in
-- place since 2026-12-13), so the alerts no longer use Resend's shared test
-- sender. Only the "from" line changes; everything else is as it was.

CREATE OR REPLACE FUNCTION "public"."send_admin_email"("p_subject" "text", "p_html" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  api_key text;
  admin_row record;
begin
  select decrypted_secret into api_key
  from vault.decrypted_secrets
  where name = 'resend_api_key'
  limit 1;

  if api_key is null then
    raise warning 'resend_api_key not set in Vault — skipping email send';
    return;
  end if;

  for admin_row in select email from profiles where is_admin = true loop
    -- Per-admin error boundary: if sending to one admin fails, the others
    -- (once there's more than one) still get their email.
    begin
      perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || api_key,
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object(
          'from', 'Omes <noreply@omes.app>',
          'to', admin_row.email,
          'subject', p_subject,
          'html', p_html
        )
      );
    exception when others then
      raise warning 'send_admin_email failed for %: %', admin_row.email, sqlerrm;
    end;
  end loop;
end;
$$;

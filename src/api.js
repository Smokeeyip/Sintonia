import { createClient } from "@supabase/supabase-js";

export function makeApi(config, vault) {
  const client = createClient(config.url, config.key, {
    auth: {
      storage: vault.storage,
      storageKey: vault.storageKey,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });

  async function result(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  return {
    rpc: (name, params) => result(client.rpc("sintonia_" + name, params)),
    session: async () => (await result(client.auth.getSession())).session,
    async signInWithAccessCode(input) {
      const code = input.toLowerCase().replace(/[\s-]/g, "");
      if (!/^[0-9a-f]{32}$/.test(code)) throw new Error("access_code_format");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
      const account = Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
        byte.toString(16).padStart(2, "0")).join("");
      const data = await result(client.auth.signInWithPassword({
        email: `acesso-${account}@sintonia.invalid`,
        password: "Sc!1" + code,
      }));
      return data.session;
    },
    signInWithGoogle: () => result(client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: new URL("./", location.href).href,
        queryParams: { prompt: "select_account" },
      },
    })),
    sendEmail: (email) => result(client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: new URL("./", location.href).href },
    })),
    verifyLink: async (code) =>
      (await result(client.auth.exchangeCodeForSession(code))).session,
    verifyCode: async (email, token) =>
      (await result(client.auth.verifyOtp({ email, token, type: "email" }))).session,
    signOut: () => result(client.auth.signOut({ scope: "local" })),
    listenForSignOut: (callback) => client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setTimeout(callback, 0);
    }),
    subscribe(user, callback) {
      const filter = {
        schema: "public", table: "sintonia_events", filter: "recipient=eq." + user,
      };
      const channel = client.channel("sintonia-events-" + user)
        .on("postgres_changes", { ...filter, event: "INSERT" }, callback)
        .on("postgres_changes", { ...filter, event: "UPDATE" }, callback)
        .subscribe((status) => { if (status === "SUBSCRIBED") callback(); });
      return () => client.removeChannel(channel);
    },
  };
}

export function serverMessage(error) {
  const messages = {
    signin_required: "Entre com seu e-mail para continuar.",
    pair_required: "Crie um espaço ou entre com um código primeiro.",
    already_paired: "Sua conta já tem um espaço.",
    invite_closed: "Este espaço já está em dupla.",
    partner_required: "Seu par pode entrar pelo código de convite.",
    day_changed: "O dia virou. Atualizamos o seu check-in.",
    needs_already_saved: "As escolhas de hoje já foram registradas. Você pode retirar opções.",
    capsule_future: "Escolha uma data a partir de amanhã.",
    signals_cooldown: "Dê um tempinho antes de enviar outro sinal. 💛",
    invalid_schedule: "Revise os horários e a data antes de salvar.",
    pin_format: "O PIN deve ter 6 números.",
    pin_active: "Este aparelho já tem um PIN.",
    pin_wrong: "O PIN está incorreto. Você pode tentar de novo.",
    pin_wait: "Espere um minuto para tentar o PIN novamente.",
    pin_locked: "Desbloqueie com o PIN para continuar.",
    invalid_push_device: "Não foi possível registrar este navegador. Experimente desligar e ativar de novo.",
    push_device_limit: "Você já tem 5 aparelhos registrados neste espaço.",
    push_denied: "O navegador bloqueou as notificações. Confira as permissões do site.",
    push_unavailable: "As notificações precisam de um navegador compatível e de HTTPS.",
    push_unconfigured: "As notificações ainda precisam ser configuradas no servidor.",
    push_key_changed: "A chave de notificações foi atualizada. Toque em Ativar neste aparelho de novo.",
    push_timeout: "O navegador ainda está preparando as notificações. Tente novamente.",
    copy_unavailable: "Selecione o código para copiá-lo.",
    invite_invalid: "Código indisponível. Confira com seu par ou peça um novo.",
    invite_wait: "Aguarde 15 minutos antes de tentar outro código.",
    email_wait: "Aguarde um minuto antes de pedir outro código.",
    access_code_format: "Cole o código pessoal completo para entrar.",
    invalid_credentials: "Código pessoal inválido. Confira e tente novamente.",
    network_offline: "Sem conexão no momento. Tente novamente quando a internet voltar.",
    otp_expired: "O código está incorreto ou expirou. Confira o e-mail ou solicite outro.",
    sign_in_incomplete: "Não foi possível concluir a entrada. Tente novamente no mesmo navegador.",
    over_email_send_rate_limit: "O envio de códigos está temporariamente limitado. Tente em alguns minutos.",
    over_request_rate_limit: "Muitas tentativas. Aguarde um pouco antes de tentar novamente.",
    email_address_not_authorized: "Este projeto ainda precisa configurar o envio de e-mails.",
  };
  const message = messages[error?.code] ?? messages[error?.message];
  if (message) return message;
  if (error?.code === "23514" || error?.code === "23502") return "Confira os campos e tente novamente.";
  if (!navigator.onLine) return messages.network_offline;
  return "Não foi possível concluir agora. Tente novamente em instantes.";
}

import {
  moods, lights, needs, signals, pauseNotes, prefs, weekdays, questions, dateIdeas,
  dateAt, datePlus, displayDay, displayTime,
} from "./content.js";

export const tabs = {
  today: { icon: "☀︎", title: "Hoje" },
  duo: { icon: "♡", title: "Nós dois" },
  week: { icon: "▦", title: "Semana" },
  wall: { icon: "✿", title: "Mural" },
  settings: { icon: "⚙︎", title: "Ajustes" },
};

export function esc(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

const checked = (value) => value ? "checked" : "";
const active = (value) => value ? "true" : "false";
const symbol = (value) => `<span class="symbol" aria-hidden="true">${value}</span>`;
const safeLevel = (value) => Math.min(10, Math.max(0, Number(value) || 0));
const labelList = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

function mark() {
  return `<div class="mark"><span class="mark-icon" aria-hidden="true">♡</span><span>Sintonia</span></div>`;
}

function hero(title, subtitle, date, kind = "") {
  return `<header class="hero ${kind}">
    <div class="hero-content">
      ${date ? `<div class="hero-date">${symbol("◷")} ${esc(date)}</div>` : ""}
      <h1 id="view-title" tabindex="-1">${title}</h1>
      ${subtitle ? `<p>${subtitle}</p>` : ""}
    </div>
    <div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><b>♡</b><b>♡</b><span>✦</span></div>
  </header>`;
}

function toggle(name, title, value) {
  return `<label class="toggle"><span>${title}</span><input type="checkbox" name="${name}" ${checked(value)}>
    <span class="switch" aria-hidden="true"></span></label>`;
}

function textField(label, name, value, attributes = "") {
  return `<label class="field"><span>${label}</span><input name="${name}" value="${esc(value)}" ${attributes}></label>`;
}

export function entryScreen(state) {
  const top = `${mark()}<button type="button" class="utility icon-only" data-action="theme"
    aria-label="${state.theme === "dark" ? "Tema claro" : "Tema escuro"}">${symbol(state.theme === "dark" ? "☀" : "☾")}</button>`;
  let body;

  if (state.stage === "setup") {
    body = `<h1>Conecte o Sintonia</h1><p>Configure o Supabase e publique com os dados do seu projeto para usar em dois aparelhos.</p>
      <p class="small muted">O guia de instalação acompanha os arquivos do app.</p>`;
  } else if (state.stage === "loading") {
    body = `<h1>Um momento</h1><p role="status">Abrindo seu espaço.</p>`;
  } else if (state.stage === "locked") {
    body = `<h1>Seu espaço está bloqueado</h1>
      <form data-form="unlock">
        ${textField("PIN deste aparelho", "pin", "", 'type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required autocomplete="off"')}
        <button class="primary" type="submit">Desbloquear</button>
      </form>
      <button class="link-button" type="button" data-action="forget-pin">Esqueci meu PIN</button>`;
  } else if (state.stage === "pair") {
    const joining = state.pairMode === "join";
    body = `<h1>Um espaço para vocês</h1><p>Use um apelido e escolha como conectar os dois aparelhos.</p>
      <div class="segmented" aria-label="Pareamento">
        <button type="button" data-action="pair-mode" data-value="create" aria-pressed="${active(!joining)}">Criar espaço</button>
        <button type="button" data-action="pair-mode" data-value="join" aria-pressed="${active(joining)}">Usar convite</button>
      </div>
      <form data-form="${joining ? "join" : "create"}">
        ${textField("Seu apelido", "nickname", state.pairName, 'maxlength="32" required autocomplete="nickname"')}
        ${joining ? textField("Código de convite", "code", "", 'maxlength="19" required autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX"') : ""}
        <button class="primary" type="submit">${joining ? "Conectar" : "Criar e gerar convite"}</button>
      </form>
      ${state.demo ? "" : '<button type="button" class="link-button" data-action="sign-out">Sair da conta</button>'}`;
  } else {
    const sent = Boolean(state.email);
    const emailForm = `<form data-form="${sent ? "verify" : "email"}">
      ${sent ? textField("Código de acesso", "token", "", 'inputmode="numeric" maxlength="10" pattern="[0-9]{6,10}" autocomplete="one-time-code" required')
        : textField("Seu e-mail", "email", "", 'type="email" autocomplete="email" placeholder="voce@exemplo.com" required')}
      <button class="primary" type="submit">${sent ? "Entrar com código" : "Enviar e-mail de acesso"}</button>
    </form>`;
    const accessForm = `<form data-form="access-code">
      ${textField("Código pessoal", "access_code", "", 'type="password" maxlength="64" autocomplete="current-password" spellcheck="false" required')}
      <button class="primary" type="submit">Entrar</button>
    </form>`;
    body = `<h1>${sent ? "Confira o seu e-mail" : "Um lugar para os dois"}</h1>
      <p>${sent ? `Enviamos uma mensagem para <strong>${esc(state.email)}</strong>. Abra o link neste mesmo navegador ou digite o código recebido.` : "Use seu código pessoal para abrir o espaço de vocês."}</p>
      ${sent ? emailForm : `${accessForm}
        ${state.googleSignIn ? '<button class="primary google-sign-in" type="button" data-action="google-sign-in">Entrar com Google</button>' : ""}
        <details class="email-sign-in"><summary>Entrar por e-mail</summary>${emailForm}</details>`}
      ${sent ? `<div class="inline-actions"><button class="link-button" type="button" data-action="resend">Reenviar e-mail</button>
        <button class="link-button" type="button" data-action="email-reset">Trocar e-mail</button></div>` : ""}`;
  }

  return `<main class="entry"><div class="entry-top">${top}</div>
    <div class="entry-card card">${body}</div>
    <span class="entry-art" aria-hidden="true">♡</span></main>`;
}

export function shell(state) {
  const s = state.snapshot;
  const navigation = Object.entries(tabs).map(([key, tab]) =>
    `<button type="button" class="nav-button" data-action="tab" data-value="${key}"
      ${key === state.tab ? 'aria-current="page"' : ""}>${symbol(tab.icon)}<span>${tab.title}</span></button>`
  ).join("");
  const themeIcon = state.theme === "dark" ? "☀" : "☾";
  const initial = esc([...s.profile.nickname][0]?.toLocaleUpperCase("pt-BR") ?? "♡");

  return `<a class="skip" href="#content">Ir para o conteúdo</a>
    <aside class="sidebar">${mark()}
      <nav aria-label="Navegação">${navigation}</nav>
      <div class="sidebar-bottom">
        <span class="avatar" aria-hidden="true">${initial}</span>
        <div><strong>${esc(s.profile.nickname)}</strong><span>${s.pair.has_partner ? `Com ${esc(s.pair.partner_name)}` : "Seu espaço"}</span></div>
      </div>
    </aside>
    <div class="workspace">
      <div class="topbar">
        <div class="mobile-mark">${mark()}</div>
        <div class="top-actions">
          ${state.demo ? '<span class="preview-label">Demonstração</span><button type="button" class="utility" data-action="demo-switch">Trocar pessoa</button>' : ""}
          ${state.vault?.enabled() ? `<button type="button" class="utility" data-action="lock">${symbol("⋄")} Bloquear</button>` : ""}
          <button type="button" class="utility icon-only" data-action="theme" aria-label="${state.theme === "dark" ? "Tema claro" : "Tema escuro"}">${symbol(themeIcon)}</button>
        </div>
      </div>
      <main id="content" class="content" tabindex="-1">${views[state.tab](state)}</main>
    </div>`;
}

function range(name, title, value) {
  return `<label class="range-field">
    <span class="range-head">${title} <output data-range="${name}">${safeLevel(value)}<small>/10</small></output></span>
    <input type="range" name="${name}" min="0" max="10" value="${safeLevel(value)}" aria-label="${title}">
    <span class="range-ends"><span>0</span><span>10</span></span>
  </label>`;
}

function todayView(state) {
  const s = state.snapshot;
  const draft = state.draft;
  const localDate = displayDay(s.day, { weekday: "long", day: "numeric", month: "long" });
  const date = localDate[0].toLocaleUpperCase("pt-BR") + localDate.slice(1);
  const locked = Boolean(s.own);
  const allowed = s.own?.needs ?? [];
  return `${hero("Como você está hoje?", "Um momento pra perceber como você chega e o que precisa.", date)}
    <form data-form="checkin" class="checkin-grid">
      <div class="stack">
        <section class="card">
          <div class="card-top"><h2>Meu humor</h2>${s.own ? '<span class="state-label">Salvo hoje</span>' : ""}</div>
          <div class="moods" aria-label="Meu humor">
            ${moods.map((item, index) => `<button type="button" class="mood" data-action="mood" data-value="${index + 1}"
              aria-pressed="${active(draft.mood === index + 1)}"><span aria-hidden="true">${item.emoji}</span>${item.label}</button>`).join("")}
          </div>
          <div class="range-grid">${range("energy", "Energia", draft.energy)}${range("social", "Bateria social", draft.social)}</div>
        </section>
        <section class="card">
          <h2>Hoje eu preciso de…</h2>
          <p class="muted small">${locked ? "Você pode retirar escolhas de hoje a qualquer momento." : "Só aparece em Nós dois se vocês escolherem a mesma coisa."}</p>
          <div class="chips" aria-label="Escolhas de hoje">
            ${Object.entries(needs).map(([key, label]) => `<button type="button" class="chip" data-action="need" data-value="${key}"
              aria-pressed="${active(draft.needs.includes(key))}" ${locked && !allowed.includes(key) ? "disabled" : ""}>${label}</button>`).join("")}
          </div>
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <h2>Meu semáforo</h2>
          <div class="lights" aria-label="Meu semáforo">
            ${Object.entries(lights).map(([key, light]) => `<button type="button" class="light-button"
              data-action="light" data-value="${key}" aria-pressed="${active(draft.light === key)}">
              <span class="light-dot ${key}" aria-hidden="true"></span>
              <strong>${light.label}</strong>
            </button>`).join("")}
          </div>
          ${toggle("share_state", "Compartilhar humor, energia, bateria e semáforo", draft.share_state)}
        </section>
        <section class="card note-card">
          <h2>Um recado <small>opcional</small></h2>
          <label class="sr-only" for="checkin-note">Seu recado</label>
          <textarea id="checkin-note" name="note" maxlength="240" rows="2" placeholder="Escreva do seu jeito…">${esc(draft.note)}</textarea>
          ${toggle("share_note", "Compartilhar recado", draft.share_note)}
        </section>
      </div>
      <div class="checkin-actions">
        <button class="primary" type="submit">${locked ? "Atualizar meu check-in" : "Salvar meu check-in"}</button>
        <button class="soft-button pause-button" type="button" data-action="pause">${symbol("♡")} Hoje não, e está tudo bem</button>
      </div>
    </form>`;
}

function signalHistory(s) {
  if (!s.signals.length) return "";
  return `<ul class="signals-history" aria-label="Sinais recentes">
    ${s.signals.slice(0, 8).map((entry) => {
      const signal = signals[entry.kind];
      return `<li>${symbol(signal.emoji)} <span><strong>${signal.label}</strong><small>${entry.mine ? "Você enviou" : "Você recebeu"}</small></span>
        <time datetime="${esc(entry.created_at)}">${esc(displayTime(entry.created_at))}</time></li>`;
    }).join("")}
  </ul>`;
}

function inviteCard(code) {
  return `<section class="card invite-card"><h2>Convide seu par</h2>
    <p class="muted small">Envie o código em privado. Ele vence em 24 horas e funciona uma vez.</p>
    ${code ? `<div class="invite-code"><code tabindex="0">${esc(code)}</code>
      <button class="soft-button" type="button" data-action="copy-invite">Copiar</button></div>` : ""}
    <button type="button" class="link-button" data-action="new-invite">Gerar ${code ? "outro" : "um"} código</button>
  </section>`;
}

function personStatus(name, person) {
  const mood = moods[person?.mood - 1];
  const light = lights[person?.light];
  return `<div class="person-state">
    <h3>${esc(name)}</h3>
    <div class="person-details">
      ${mood ? `<span>${symbol(mood.emoji)} ${mood.label}</span>` : ""}
      ${light ? `<span><i class="light-dot ${person.light}" aria-hidden="true"></i>${light.label}</span>` : ""}
      ${person?.energy != null ? `<span>Energia ${safeLevel(person.energy)}/10</span>` : ""}
      ${person?.social != null ? `<span>Bateria social ${safeLevel(person.social)}/10</span>` : ""}
    </div>
    ${person?.note ? `<blockquote>${esc(person.note)}</blockquote>` : ""}
    ${!mood && !light && person?.energy == null && !person?.note ? '<p class="muted small">Um espaço pra compartilhar no seu tempo.</p>' : ""}
  </div>`;
}

function dateIdeasCard(state, matches) {
  const s = state.snapshot;
  const low = (s.own?.energy != null && s.own.energy <= 4) ||
    (s.duo.partner?.energy != null && s.duo.partner.energy <= 4);
  const defaultType = low || matches.includes("casa") || matches.includes("silencio") ? "casa"
    : matches.includes("sair") ? "rua" : "barato";
  const type = state.ideaType || defaultType;
  const idea = dateIdeas[type].ideas[state.ideaIndex % dateIdeas[type].ideas.length];
  const weekStart = Date.UTC(2026, 0, 5, 12);
  const week = Math.floor((dateAt(s.day).getTime() - weekStart) / 604800000);
  const question = questions[((week % questions.length) + questions.length) % questions.length];
  return `<div class="stack">
    <section class="card idea-card">
      <h2>Ideia de date</h2>
      <div class="chips" aria-label="Tipo de date">
        ${Object.entries(dateIdeas).map(([key, entry]) => `<button type="button" class="chip" data-action="idea-type"
          data-value="${key}" aria-pressed="${active(key === type)}">${entry.label}</button>`).join("")}
      </div>
      <p>${idea}</p><button class="link-button" type="button" data-action="more-idea">Outra ideia</button>
    </section>
    <section class="card question-card"><h2>Pergunta da semana</h2><p>${question}</p></section>
  </div>`;
}

function duoView(state) {
  const s = state.snapshot;
  const matches = s.duo.matches.filter((key) => Object.hasOwn(needs, key));
  const shared = matches.length ? labelList.format(matches.map((key) => needs[key].toLocaleLowerCase("pt-BR"))) : "";
  const own = {
    ...(s.own?.share_state ? s.own : {}),
    note: s.own?.share_note ? s.own.note : "",
  };
  const summaryTitle = state.showSummary ? "Resumo de hoje" : "Sintonia de hoje";
  return `${hero("Nós dois", "Um espaço pra vocês se encontrarem no ritmo de hoje.", null, "lilac")}
    ${s.pair.has_partner ? `<div class="split">
      <div class="stack">
        <section class="card match-card">
          <div class="card-top"><h2>${summaryTitle}</h2><span class="match-heart" aria-hidden="true">♡</span></div>
          <p class="match-phrase">${shared ? `Vocês dois escolheram ${esc(shared)} hoje. 💛` : "Cada um no seu ritmo hoje. 💛"}</p>
          ${shared ? `<div class="chips">${matches.map((key) => `<span class="chip shared-chip">${needs[key]}</span>`).join("")}</div>` : ""}
        </section>
        <section class="card"><h2>Como vocês estão</h2><div class="people-grid">
          ${personStatus("Você", own)}${personStatus(s.pair.partner_name, s.duo.partner)}</div></section>
        <section class="card"><h2>Sinais rápidos</h2>
          <div class="signal-buttons">${Object.entries(signals).map(([key, item]) =>
            `<button class="soft-button" type="button" data-action="signal" data-value="${key}">${symbol(item.emoji)} ${item.label}</button>`).join("")}</div>
          ${signalHistory(s)}
        </section>
      </div>
      ${dateIdeasCard(state, matches)}
    </div>` : inviteCard(state.invite)}`;
}

function weekHistoryDay(entry) {
  const day = displayDay(entry.day, { weekday: "short", day: "numeric" });
  const sample = (value) => {
    if (!value) return '<span class="muted" aria-label="Sem dado compartilhado">—</span>';
    const level = safeLevel(value.energy);
    const mood = moods[value.mood - 1];
    return `<span class="week-sample"><span class="week-emoji" ${mood ? `role="img" aria-label="${mood.label}"` : 'aria-hidden="true"'}>${mood?.emoji ?? "·"}</span>
      <progress max="10" value="${level}" aria-label="Energia ${level} de 10"></progress><span>${level}/10</span></span>`;
  };
  return `<tr><th scope="row">${esc(day)}</th><td>${sample(entry.own)}</td><td>${sample(entry.partner)}</td></tr>`;
}

function weekView(state) {
  const s = state.snapshot;
  const since = displayDay(s.week[0].day, { day: "numeric", month: "short" });
  const until = displayDay(s.day, { day: "numeric", month: "short" });
  const pattern = s.pattern;
  return `${hero("A semana de vocês", "Veja como o humor e a energia variaram nos últimos sete dias.", null, "sage")}
    <section class="card week-card"><div class="card-top"><h2>Humor e energia</h2><span class="state-label">${esc(since)} – ${esc(until)}</span></div>
      <table><thead><tr><th scope="col">Dia</th><th scope="col">Você</th><th scope="col">${esc(s.pair.partner_name || "Seu par")}</th></tr></thead>
        <tbody>${s.week.map(weekHistoryDay).join("")}</tbody></table>
      <p class="muted small">A coluna do seu par mostra os dias em que ele escolheu compartilhar.</p>
    </section>
    ${pattern ? `<section class="card week-card"><h2>Seu ritmo</h2><p>Nas últimas semanas, suas ${weekdays[pattern.weekday - 1].toLocaleLowerCase("pt-BR")}s
      tiveram média de energia de ${Number(pattern.average).toLocaleString("pt-BR")}/10 em ${pattern.count} registros. Que tal deixar um respiro nesse dia?</p></section>` : ""}`;
}

function wallTile(entry) {
  const capsule = entry.kind === "capsule";
  const day = entry.opens_on ? displayDay(entry.opens_on, { day: "numeric", month: "long", year: "numeric" }) : "";
  return `<article class="wall-tile">
    <div class="card-top"><h3>${capsule ? "Cápsula" : "Gratidão"}</h3><span class="state-label">${entry.mine ? "Você" : esc(entry.author)}</span></div>
    ${entry.locked ? `<p class="muted">Abre em ${esc(day)}.</p>` : `<p class="message-body">${esc(entry.body)}</p>`}
    <div class="tile-footer"><time datetime="${esc(entry.created_at)}">${esc(displayTime(entry.created_at))}</time>
      ${entry.mine ? `<button class="link-button" type="button" data-action="delete-entry" data-value="${esc(entry.id)}">Apagar mensagem</button>` : ""}</div>
  </article>`;
}

function wallView(state) {
  const min = datePlus(state.snapshot.day, 1);
  return `${hero("Mural de vocês", "Guarde um agradecimento ou escreva algo para o futuro.", null, "lilac")}
    <div class="split wall-grid">
      <section class="card"><h2>Mensagens</h2>
        <div class="wall-list">${state.wall.length ? state.wall.map(wallTile).join("")
          : '<p class="muted">Quando vocês escreverem, as mensagens aparecem aqui.</p>'}</div>
        ${state.wallMore ? '<button type="button" class="soft-button" data-action="wall-more">Ver mais mensagens</button>' : ""}
      </section>
      <section class="card wall-compose"><h2>Nova mensagem</h2>
        <form data-form="wall" class="stack">
          <label class="field"><span>Tipo</span><select name="kind">
            <option value="gratitude">Gratidão</option><option value="capsule">Cápsula</option>
          </select></label>
          <label class="field" data-wall-date hidden><span>Abrir em</span><input name="opens_on" type="date" min="${esc(min)}"></label>
          <label class="field"><span>Mensagem</span><textarea name="body" rows="5" maxlength="600" placeholder="Por hoje, quero guardar…" required></textarea></label>
          <button class="primary" type="submit">Guardar mensagem</button>
        </form>
      </section>
    </div>`;
}

function scheduleTime(label, key, schedule) {
  return textField(label, key, schedule[key].slice(0, 5), 'type="time" required');
}

function scheduleDay(key, schedule) {
  return `<label class="field"><span>Dia da semana</span><select name="${key}">${weekdays.map((name, index) =>
    `<option value="${index + 1}" ${schedule[key] === index + 1 ? "selected" : ""}>${name}</option>`).join("")}</select></label>`;
}

function settingsView(state) {
  const s = state.snapshot;
  const schedule = s.pair.schedule;
  const pin = state.vault?.enabled();
  return `${hero("Ajustes", "Cada um escolhe como quer receber lembretes e proteger seu acesso.", null, "sage")}
    <div class="split settings-grid">
      <div class="stack">
        <section class="card"><h2>Meu perfil e notificações</h2>
          <form data-form="profile" class="stack">
            ${textField("Meu apelido", "name", s.profile.nickname, 'required maxlength="32" autocomplete="nickname"')}
            <div>${Object.entries(prefs).map(([key, label]) => toggle(key, label, s.profile[key])).join("")}</div>
            <button class="primary" type="submit">Salvar minhas preferências</button>
          </form>
          <div class="section-divider">
            <h3>Notificações neste aparelho</h3>
            ${state.demo ? '<p class="small muted">Na demonstração, os sinais ficam na tela.</p>' :
            `<p class="small muted" data-push-status>${state.pushEnabled ? "Ativas neste aparelho." : "Ative para receber avisos com o app fechado."}</p>
             <button class="soft-button" type="button" data-action="${state.pushEnabled ? "push-disable" : "push-enable"}">
               ${state.pushEnabled ? "Desativar neste aparelho" : "Ativar neste aparelho"}</button>`}
          </div>
        </section>
        <section class="card"><h2>Horários de vocês</h2><p class="small muted">Horário de Brasília. Os dois podem editar.</p>
          <form data-form="schedule" class="stack">
            <div class="two-fields">${scheduleTime("Check-in diário", "daily_time", schedule)}
              ${scheduleTime("Resumo da noite", "summary_time", schedule)}</div>
            <fieldset><legend>Date da semana</legend><div class="two-fields">${scheduleDay("date_days_iso", schedule)}
              ${scheduleTime("Hora", "date_time", schedule)}</div></fieldset>
            <fieldset><legend>Pergunta da semana</legend><div class="two-fields">${scheduleDay("question_days_iso", schedule)}
              ${scheduleTime("Hora", "question_time", schedule)}</div></fieldset>
            <fieldset><legend>Aniversário de namoro</legend><div class="two-fields">
              ${textField("Data", "anniversary", schedule.anniversary, 'type="date" max="' + esc(s.day) + '"')}
              ${scheduleTime("Hora", "anniversary_time", schedule)}</div></fieldset>
            <button class="primary" type="submit">Salvar horários</button>
          </form>
        </section>
      </div>
      <div class="stack">
        <section class="card"><h2>Acesso neste aparelho</h2>
          ${state.demo ? '<p class="muted small">O PIN fica disponível na versão conectada.</p>' :
            `<p class="muted small">${pin ? "O PIN bloqueia este aparelho após 5 minutos sem uso." : "Crie um PIN de 6 números para bloquear a sua sessão neste aparelho."}</p>
            ${pin ? `<button type="button" class="soft-button" data-action="lock">Bloquear agora</button>
              <button type="button" class="link-button" data-action="disable-pin">Remover PIN</button>` :
              `<form data-form="pin-enable">
                ${textField("Novo PIN", "pin", "", 'type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="new-password" required')}
                ${textField("Repetir PIN", "confirm_pin", "", 'type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="new-password" required')}
                <button type="submit" class="soft-button">Ativar PIN</button></form>`}
              <button class="link-button sign-out" type="button" data-action="sign-out">Sair da conta</button>`}
        </section>
        <section class="card"><h2>Instalar o app</h2>
          ${state.install ? '<button type="button" class="soft-button" data-action="install">Instalar Sintonia</button>' :
            '<p class="small muted">No iPhone, no Safari, use Compartilhar e depois Adicionar à Tela de Início. No Android, procure Instalar app no menu do navegador.</p>'}
        </section>
        ${s.pair.has_partner ? "" : inviteCard(state.invite)}
        <section class="card danger-card"><h2>Dados do casal</h2>
          <p class="small muted">Apagar tudo exclui os check-ins, os sinais e o mural dos dois e desfaz o pareamento.</p>
          <button type="button" class="danger-button" data-action="delete-pair">Apagar tudo</button>
        </section>
      </div>
    </div>`;
}

const views = { today: todayView, duo: duoView, week: weekView, wall: wallView, settings: settingsView };

export function pauseForm() {
  return `<h2 id="dialog-title">Hoje não, e está tudo bem</h2>
    <p>As escolhas de hoje serão retiradas. Você pode deixar um recado carinhoso, se quiser.</p>
    <form data-form="pause">
      <label class="field"><span>Enviar recado</span><select name="pause_note">
        <option value="">Só tirar minhas escolhas</option>
        ${pauseNotes.map((note, index) => `<option value="${index}">${esc(note)}</option>`).join("")}
      </select></label>
      <div class="dialog-actions"><button type="button" class="soft-button" data-action="close-dialog">Voltar</button>
        <button class="primary" type="submit">Guardar assim</button></div>
    </form>`;
}

export function confirmForm(kind, id) {
  const templates = {
    deletePair: ["Apagar tudo?", "Os registros dos dois serão apagados e o pareamento será desfeito. Vocês poderão entrar novamente com seus e-mails.",
      textField("Digite APAGAR para confirmar", "confirm", "", 'required pattern="APAGAR" autocomplete="off"'), "Apagar dados do casal"],
    deleteEntry: ["Apagar mensagem?", "A mensagem sai do mural de vocês.",
      `<input type="hidden" name="id" value="${esc(id)}">`, "Apagar mensagem"],
    forgetPin: ["Entrar de novo por e-mail?", "A sessão e o PIN deste aparelho serão removidos.", "", "Entrar por e-mail"],
    disablePin: ["Remover PIN deste aparelho?", "Este aparelho poderá abrir sua sessão enquanto ela estiver ativa.", "", "Remover PIN"],
  };
  const [title, description, field, label] = templates[kind];
  return `<h2 id="dialog-title">${title}</h2><p>${description}</p>
    <form data-form="${kind}">${field}<div class="dialog-actions">
      <button type="button" class="soft-button" data-action="close-dialog">Voltar</button>
      <button class="${kind.startsWith("delete") ? "danger-button" : "primary"}" type="submit">${label}</button>
    </div></form>`;
}

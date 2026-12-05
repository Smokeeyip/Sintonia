import { makeApi, serverMessage } from "./api.js";
import { blankCheckin, datePlus, needs, lights, pauseNotes, prefs, signals } from "./content.js";
import { makeDemo } from "./demo.js";
import { createVault } from "./vault.js";
import { confirmForm, entryScreen, pauseForm, shell, tabs } from "./views.js";

const root = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const notice = document.querySelector("#notice");
const config = globalThis.SINTONIA_CONFIG ?? {};
const themeKey = "sintonia:theme";
const query = new URLSearchParams(location.search);
const state = {
  stage: "loading", session: null, snapshot: null, draft: blankCheckin(), draftDirty: false,
  extraDirty: false, demo: DEMO_BUILD, tab: Object.hasOwn(tabs, query.get("tab")) ? query.get("tab") : "today",
  showSummary: query.get("from") === "summary",
  email: "", lastEmailAt: 0, googleSignIn: config.googleSignIn === true,
  pairMode: "create", pairName: "", theme: getTheme(), invite: "",
  ideaType: "", ideaIndex: 0, wall: [], wallMore: false, install: null, pushEnabled: false,
  vault: null, busy: false,
};
const jobs = new Map();
let api;
let unsubscribe = () => {};
let syncQueue = Promise.resolve();
let noticeTimer;
let lastActive = Date.now();
let registration;
let pushManager;
let modalOpener;

function getTheme() {
  try {
    const stored = localStorage.getItem(themeKey);
    if (["light", "dark"].includes(stored)) return stored;
  } catch {
    // The offline demonstration also opens in browsers that restrict file storage.
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function render(focus = false) {
  document.documentElement.dataset.theme = state.theme;
  document.querySelector('meta[name="theme-color"]').content = state.theme === "dark" ? "#201c22" : "#f8f5f0";
  root.innerHTML = state.stage === "app" ? shell(state) : entryScreen(state);
  if (focus) (root.querySelector("#view-title") ?? root.querySelector("h1"))?.focus();
}

function showNotice(message, error = false) {
  window.clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.dataset.error = String(error);
  notice.classList.add("visible");
  noticeTimer = setTimeout(() => notice.classList.remove("visible"), error ? 7500 : 3300);
}

function showDialog(markup, opener) {
  modalOpener = opener;
  dialog.innerHTML = markup;
  dialog.showModal();
}

dialog.addEventListener("close", () => {
  dialog.replaceChildren();
  if (modalOpener?.isConnected) modalOpener.focus();
  modalOpener = null;
});

function setDraft(own) {
  state.draft = own ? structuredClone(own) : blankCheckin();
  state.draftDirty = false;
}

async function refresh({ force = false, loadWall = false } = {}) {
  const session = state.session;
  if (!session) return;
  const previous = state.snapshot;
  const next = await api.rpc("snapshot");
  if (state.session !== session) return;

  const newContext = previous?.pair?.id !== next.pair?.id || previous?.day !== next.day;
  const stage = next.pair ? "app" : "pair";
  const stageChanged = stage !== state.stage;
  state.snapshot = next;
  state.stage = stage;
  if (!next.pair || next.pair.has_partner) state.invite = "";
  if (newContext || !state.draftDirty) setDraft(next.own);
  if (newContext) {
    state.extraDirty = false;
    state.wall = [];
    state.wallMore = false;
    state.pushEnabled = false;
    jobs.clear();
    if (dialog.open) dialog.close();
  }

  let wallChanged = false;
  if (next.pair && (state.tab === "wall" || loadWall)) {
    const wall = await api.rpc("wall");
    if (state.session !== session) return;
    wallChanged = JSON.stringify(wall) !== JSON.stringify(state.wall.slice(0, 20));
    if (wallChanged || loadWall) {
      state.wall = wall;
      state.wallMore = wall.length === 20;
    }
  }

  const changed = JSON.stringify(next) !== JSON.stringify(previous) || wallChanged;
  if (force || stageChanged || newContext ||
      (changed && !state.busy && !state.extraDirty && !(state.tab === "today" && state.draftDirty) && !dialog.open)) {
    render();
  }
}

function sync(options) {
  const next = syncQueue.then(() => refresh(options));
  syncQueue = next.catch(() => {});
  return next;
}

function realtimeRefresh() {
  if (state.session && document.visibilityState === "visible") sync().catch(() => {});
}

async function begin(session) {
  unsubscribe();
  state.session = session;
  state.snapshot = null;
  state.wall = [];
  state.wallMore = false;
  state.extraDirty = false;
  state.pushEnabled = false;
  jobs.clear();
  setDraft(null);
  if (!session) {
    state.stage = "email";
    render();
    return;
  }
  if (!state.demo) unsubscribe = api.subscribe(session.user.id, realtimeRefresh);
  await sync({ force: true });
  if (state.tab === "settings") await refreshDeviceStatus();
}

async function openSession() {
  const url = new URL(location.href);
  const callback = url.searchParams.get("code");
  const fragment = new URLSearchParams(url.hash.slice(1));
  const linkError = ["error", "error_code", "error_description"].some(
    (key) => url.searchParams.has(key) || fragment.has(key),
  ) || fragment.has("access_token");
  if (callback !== null || linkError) {
    for (const key of ["code", "error", "error_code", "error_description"]) url.searchParams.delete(key);
    if (linkError) url.hash = "";
    history.replaceState(history.state, "", url);
  }

  api = makeApi(config, state.vault);
  api.listenForSignOut(() => {
    if (state.session && !state.busy) {
      state.email = "";
      begin(null).catch(() => {});
    }
  });
  const existingSession = await api.session();
  if (existingSession || (callback === null && !linkError)) {
    await begin(existingSession);
    return;
  }

  let newSession = null;
  if (callback && !linkError) {
    newSession = await api.verifyLink(callback).catch(() => null);
  }
  await begin(newSession);
  if (!newSession) showNotice(serverMessage(new Error("sign_in_incomplete")), true);
}

function reloadLocked(signal) {
  if (signal) localStorage.setItem(state.vault.marker, String(Date.now()));
  if (dialog.open) dialog.close();
  root.replaceChildren();
  notice.textContent = "";
  location.reload();
}

function checkIdle() {
  if (state.session && state.vault?.enabled() && Date.now() - lastActive >= 300_000) reloadLocked(true);
}

function recordActivity() {
  checkIdle();
  lastActive = Date.now();
}

function idFor(key) {
  if (!jobs.has(key)) jobs.set(key, crypto.randomUUID());
  return jobs.get(key);
}

function currentCheckin(pause = false, pauseNote = "") {
  if (!root.querySelector('[data-form="checkin"]')) throw new Error("day_changed");
  const draft = state.draft;
  return {
    p_day: state.snapshot.day, p_mood: draft.mood, p_energy: draft.energy, p_social: draft.social,
    p_light: draft.light, p_needs: pause ? [] : draft.needs, p_share_state: draft.share_state,
    p_note: pause ? pauseNote : draft.note, p_share_note: pause ? Boolean(pauseNote) : draft.share_note,
    p_pause: pause,
  };
}

async function saveCheckin(pause = false, pauseNote = "") {
  await api.rpc("save_checkin", currentCheckin(pause, pauseNote));
  state.draftDirty = false;
  if (dialog.open) dialog.close();
  await sync({ force: true });
  showNotice(pause ? "Tudo bem fazer uma pausa. 🤍" : "Seu check-in foi salvo.");
}

async function go(tab, { summary = false } = {}) {
  if (!Object.hasOwn(tabs, tab)) return;
  if (dialog.open) dialog.close();
  state.tab = tab;
  state.showSummary = summary;
  state.extraDirty = false;
  render(true);
  if (state.stage !== "app") return;
  if (tab === "wall") await sync({ loadWall: true });
  if (tab === "settings") await refreshDeviceStatus();
}

async function loadMoreWall() {
  const cursor = state.wall.at(-1);
  if (!cursor) return;
  const wall = await api.rpc("wall", { p_before: cursor.created_at, p_before_id: cursor.id });
  state.wall = [...state.wall, ...wall];
  state.wallMore = wall.length === 20;
  render();
}

function startWorker() {
  if (!state.demo && isSecureContext && "serviceWorker" in navigator) {
    registration = navigator.serviceWorker.register("./sw.js").catch(() => null);
    registration.then(async (worker) => {
      if (worker) pushManager = (await navigator.serviceWorker.ready).pushManager;
    }).catch(() => {});
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type !== "sintonia-push") return;
      go(event.data.tab, { summary: event.data.summary }).catch(() => {});
    });
  }
}

function canPush() {
  return Boolean(registration && "PushManager" in window && "Notification" in window);
}

async function getPushManager() {
  if (!canPush()) throw new Error("push_unavailable");
  if (!await registration) throw new Error("push_unavailable");
  let timeout;
  try {
    const worker = await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error("push_timeout")), 5000);
    })]);
    return worker.pushManager;
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshDeviceStatus() {
  if (!canPush() || !state.snapshot?.pair || Notification.permission !== "granted") return;
  const session = state.session;
  try {
    const manager = await getPushManager();
    const subscription = await manager.getSubscription();
    const enabled = subscription ? await api.rpc("device_status", { p_endpoint: subscription.endpoint }) : false;
    if (state.session === session && state.pushEnabled !== enabled) {
      state.pushEnabled = enabled;
      if (state.tab === "settings" && !state.extraDirty && !dialog.open) render();
    }
  } catch {
    // The settings panel still lets the user retry.
  }
}

function keyBytes(key) {
  const base = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base.padEnd(Math.ceil(base.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
}

async function enablePush() {
  if (!config.vapid) throw new Error("push_unconfigured");
  if (!canPush()) throw new Error("push_unavailable");
  if (!pushManager) throw new Error("push_timeout");
  if (Notification.permission === "denied") throw new Error("push_denied");
  const applicationServerKey = keyBytes(config.vapid);
  let subscription;
  try {
    // A primeira chamada acontece no gesto de toque, inclusive no iPhone.
    subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  } catch (error) {
    if (Notification.permission === "denied" || error.name === "NotAllowedError") {
      throw new Error("push_denied");
    }
    if (error.name !== "InvalidStateError") throw error;
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await api.rpc("unsubscribe", { p_endpoint: old.endpoint });
    await old.unsubscribe();
    throw new Error("push_key_changed");
  }
  const value = subscription.toJSON();
  await api.rpc("subscribe", {
    p_endpoint: value.endpoint, p_public_key: value.keys.p256dh, p_auth_key: value.keys.auth,
  });
  state.pushEnabled = true;
  render();
  showNotice("Notificações ativas neste aparelho.");
}

async function disablePush({ bestEffort = false, keepSession = true } = {}) {
  if (!canPush()) return;
  try {
    const manager = await getPushManager();
    const subscription = await manager.getSubscription();
    if (subscription) {
      let unregistered = false;
      try {
        if (keepSession) {
          await api.rpc("unsubscribe", { p_endpoint: subscription.endpoint });
          unregistered = true;
        }
      } finally {
        const unsubscribed = await subscription.unsubscribe().catch(() => false);
        if (!bestEffort && !unregistered && !unsubscribed) throw new Error("push_unavailable");
      }
    }
    state.pushEnabled = false;
  } catch (error) {
    if (!bestEffort) throw error;
  }
}

function changeDraft(action, value) {
  const draft = state.draft;
  const field = action === "need" ? "needs" : action;
  if (action === "need") {
    if (!Object.hasOwn(needs, value)) return;
    draft.needs = draft.needs.includes(value) ? draft.needs.filter((key) => key !== value) : [...draft.needs, value];
  } else {
    const selected = action === "mood" ? Number(value) : value;
    if (action === "light" && !Object.hasOwn(lights, selected)) return;
    draft[field] = draft[field] === selected ? null : selected;
  }
  state.draftDirty = true;
  for (const button of root.querySelectorAll('[data-action="' + action + '"]')) {
    const selected = action === "mood" ? Number(button.dataset.value) : button.dataset.value;
    button.setAttribute("aria-pressed", draft[field] === selected || (action === "need" && draft.needs.includes(selected)));
  }
}

async function sendSignal(kind) {
  if (!Object.hasOwn(signals, kind)) return;
  const key = "signal:" + kind;
  await api.rpc("send_signal", { p_kind: kind, p_id: idFor(key) });
  jobs.delete(key);
  await sync({ force: true });
  showNotice("Sinal enviado. 💛");
}

async function sendEmail(email) {
  if (state.lastEmailAt && Date.now() - state.lastEmailAt < 60_000) throw new Error("email_wait");
  await api.sendEmail(email);
  state.lastEmailAt = Date.now();
  state.email = email;
  render();
  root.querySelector('[name="token"]')?.focus();
  showNotice("Confira seu e-mail.");
}

async function changePair(form, joining) {
  const name = form.get("nickname").trim();
  if (!name) {
    showNotice("Digite um apelido para continuar.", true);
    return;
  }
  if (joining) {
    const result = await api.rpc("join_pair", { p_name: name, p_code: form.get("code") });
    if (!result.ok) throw new Error(result.wait ? "invite_wait" : "invite_invalid");
  } else {
    const result = await api.rpc("create_pair", { p_name: name });
    state.invite = result.code;
    state.tab = "duo";
  }
  state.pairName = "";
  await sync({ force: true });
  showNotice(joining ? "Vocês estão conectados. 💛" : "Seu espaço está pronto.");
}

async function updateSettings(form, section) {
  if (section === "profile") {
    const profile = Object.fromEntries(Object.keys(prefs).map((key) => ["p_" + key, form.has(key)]));
    await api.rpc("update_profile", { p_name: form.get("name").trim(), ...profile });
  } else {
    const schedule = Object.fromEntries(Array.from(form.entries(), ([key, value]) =>
      ["p_" + key, key.endsWith("_iso") ? Number(value) : value || null]));
    await api.rpc("update_schedule", schedule);
  }
  state.extraDirty = false;
  await sync({ force: true });
  showNotice(section === "profile" ? "Preferências salvas." : "Horários salvos.");
}

async function postWall(form) {
  const kind = form.get("kind");
  const body = form.get("body").trim();
  if (!body) {
    showNotice("Escreva uma mensagem antes de guardar.", true);
    return;
  }
  const opens = kind === "capsule" ? form.get("opens_on") : null;
  const key = JSON.stringify(["wall", kind, body, opens]);
  await api.rpc("post_wall", { p_id: idFor(key), p_kind: kind, p_body: body, p_opens_on: opens });
  jobs.delete(key);
  state.extraDirty = false;
  await sync({ force: true, loadWall: true });
  showNotice(kind === "capsule" ? "Cápsula guardada." : "Gratidão guardada.");
}

async function act(name, button) {
  const value = button.dataset.value;
  switch (name) {
    case "tab": await go(value); break;
    case "theme":
      state.theme = state.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = state.theme;
      document.querySelector('meta[name="theme-color"]').content = state.theme === "dark" ? "#201c22" : "#f8f5f0";
      button.setAttribute("aria-label", state.theme === "dark" ? "Tema claro" : "Tema escuro");
      button.querySelector(".symbol").textContent = state.theme === "dark" ? "☀" : "☾";
      try { localStorage.setItem(themeKey, state.theme); } catch {} // Theme works for this visit.
      break;
    case "pair-mode":
      state.pairMode = value;
      render();
      root.querySelector('[name="nickname"]')?.focus();
      break;
    case "new-invite":
      state.invite = (await api.rpc("rotate_invite")).code;
      render();
      showNotice("Novo código de convite gerado.");
      break;
    case "copy-invite":
      try {
        await navigator.clipboard.writeText(state.invite);
        showNotice("Código copiado.");
      } catch {
        const code = root.querySelector(".invite-code code");
        const range = document.createRange();
        range.selectNodeContents(code);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        showNotice("Código selecionado. Use a opção de copiar do aparelho.");
      }
      break;
    case "email-reset": state.email = ""; render(); root.querySelector('[name="email"]')?.focus(); break;
    case "resend": await sendEmail(state.email); break;
    case "google-sign-in": await api.signInWithGoogle(); break;
    case "demo-switch":
      if (state.demo) {
        await begin(api.switchPerson());
        showNotice("Agora você está vendo o espaço de " + (state.snapshot.profile?.nickname ?? "demonstração") + ".");
      }
      break;
    case "pause": showDialog(pauseForm(), button); break;
    case "close-dialog": dialog.close(); break;
    case "forget-pin": showDialog(confirmForm("forgetPin"), button); break;
    case "disable-pin": showDialog(confirmForm("disablePin"), button); break;
    case "delete-pair": showDialog(confirmForm("deletePair"), button); break;
    case "delete-entry": showDialog(confirmForm("deleteEntry", value), button); break;
    case "lock": reloadLocked(true); break;
    case "signal": await sendSignal(value); break;
    case "idea-type": state.ideaType = value; state.ideaIndex = 0; render(); break;
    case "more-idea": state.ideaIndex += 1; render(); break;
    case "wall-more": await loadMoreWall(); break;
    case "push-enable": await enablePush(); break;
    case "push-disable": await disablePush(); render(); showNotice("Notificações desativadas neste aparelho."); break;
    case "install":
      if (state.install) {
        await state.install.prompt();
        state.install = null;
        render();
      }
      break;
    case "sign-out":
      await disablePush({ bestEffort: true });
      await api.signOut().catch(() => {});
      await state.vault.forget();
      reloadLocked(true);
      break;
  }
}

async function submit(name, form) {
  switch (name) {
    case "access-code": {
      const session = await api.signInWithAccessCode(form.get("access_code"));
      await begin(session);
      break;
    }
    case "email": await sendEmail(form.get("email").trim()); break;
    case "verify": {
      const session = await api.verifyCode(state.email, form.get("token").trim());
      state.email = "";
      await begin(session);
      break;
    }
    case "unlock":
      await state.vault.unlock(form.get("pin"));
      await openSession();
      break;
    case "create": await changePair(form, false); break;
    case "join": await changePair(form, true); break;
    case "checkin": await saveCheckin(); break;
    case "pause": {
      const value = form.get("pause_note");
      await saveCheckin(true, value === "" ? "" : pauseNotes[Number(value)]);
      break;
    }
    case "profile":
    case "schedule": await updateSettings(form, name); break;
    case "wall": await postWall(form); break;
    case "pin-enable":
      if (form.get("pin") !== form.get("confirm_pin")) {
        showNotice("Os dois campos do PIN precisam ser iguais.", true);
        return;
      }
      await state.vault.enable(form.get("pin"));
      lastActive = Date.now();
      state.extraDirty = false;
      render();
      showNotice("PIN ativo neste aparelho.");
      break;
    case "disablePin":
      await state.vault.disable();
      dialog.close();
      render();
      showNotice("PIN removido deste aparelho.");
      break;
    case "forgetPin":
      await disablePush({ bestEffort: true, keepSession: false });
      await state.vault.forget();
      reloadLocked(true);
      break;
    case "deleteEntry":
      await api.rpc("delete_wall", { p_id: form.get("id") });
      dialog.close();
      state.extraDirty = false;
      await sync({ force: true, loadWall: true });
      showNotice("Mensagem apagada.");
      break;
    case "deletePair":
      await api.rpc("delete_pair", { p_confirm: form.get("confirm") });
      await disablePush({ bestEffort: true });
      state.invite = "";
      state.tab = "today";
      dialog.close();
      await sync({ force: true });
      showNotice("Dados do casal apagados.");
      break;
  }
}

async function runButton(button, work) {
  if (state.busy) return;
  state.busy = true;
  if (button) button.disabled = true;
  try {
    await work();
  } catch (error) {
    if (["day_changed", "needs_already_saved"].includes(error?.message)) {
      state.draftDirty = false;
      await sync({ force: true }).catch(() => {});
    }
    showNotice(serverMessage(error), true);
  } finally {
    state.busy = false;
    if (button?.isConnected) button.disabled = false;
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (["mood", "light", "need"].includes(action)) {
    changeDraft(action, button.dataset.value);
    return;
  }
  runButton(button, () => act(action, button));
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const values = new FormData(form);
  runButton(event.submitter, () => submit(form.dataset.form, values));
});

document.addEventListener("input", (event) => {
  const element = event.target;
  const formType = element.form?.dataset.form;
  if (formType === "checkin") {
    const name = element.name;
    if (name === "energy" || name === "social") {
      state.draft[name] = Number(element.value);
      const output = root.querySelector('[data-range="' + name + '"]');
      output.firstChild.nodeValue = element.value;
    } else if (name === "note") {
      state.draft.note = element.value;
    } else if (name === "share_note" || name === "share_state") {
      state.draft[name] = element.checked;
    }
    state.draftDirty = true;
  } else if (["profile", "schedule", "pin-enable", "wall"].includes(formType)) {
    state.extraDirty = true;
  } else if (formType === "create" || formType === "join") {
    if (element.name === "nickname") state.pairName = element.value;
  }
});

document.addEventListener("change", (event) => {
  if (event.target.form?.dataset.form !== "wall" || event.target.name !== "kind") return;
  const dateField = root.querySelector("[data-wall-date]");
  const capsule = event.target.value === "capsule";
  dateField.hidden = !capsule;
  const date = dateField.querySelector("input");
  date.required = capsule;
  if (capsule && !date.value) date.value = datePlus(state.snapshot.day, 1);
});

document.addEventListener("visibilitychange", () => {
  checkIdle();
  realtimeRefresh();
});
for (const type of ["pointerdown", "keydown", "input"]) document.addEventListener(type, recordActivity, { passive: true });
window.addEventListener("online", realtimeRefresh);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.install = event;
  if (state.stage === "app" && state.tab === "settings" && !state.extraDirty) render();
});

window.addEventListener("storage", (event) => {
  const vault = state.vault;
  if (!vault) return;
  if (event.key === vault.marker && state.session) reloadLocked(false);
  if (event.key === vault.namespace && state.session) {
    const oldSalt = JSON.parse(event.oldValue ?? "{}").pin?.salt;
    const newSalt = JSON.parse(event.newValue ?? "{}").pin?.salt;
    if (!event.newValue || oldSalt !== newSalt) reloadLocked(false);
  }
});

async function init() {
  render();
  if (state.demo) {
    api = makeDemo();
    await begin(api.connect());
    return;
  }
  if (!config.url || !config.key) {
    state.stage = "setup";
    render();
    return;
  }
  state.vault = createVault(new URL(config.url).hostname);
  startWorker();
  if (state.vault.locked()) {
    state.stage = "locked";
    render();
  } else {
    await openSession();
  }
  setInterval(checkIdle, 10_000);
  setInterval(realtimeRefresh, 30_000);
}

init().catch((error) => {
  state.stage = state.vault?.locked() ? "locked" : "email";
  render();
  showNotice(serverMessage(error), true);
});

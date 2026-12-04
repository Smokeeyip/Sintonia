import { blankCheckin, datePlus, today } from "./content.js";

export function makeDemo() {
  let active = 0;
  let hasPair = true;
  const day = today();
  const people = [
    { nickname: "Lia", daily: false, summary: false, date: false, question: false, anniversary: false, signal: true },
    { nickname: "Theo", daily: false, summary: false, date: false, question: false, anniversary: false, signal: true },
  ];
  const checks = [null, {
    ...blankCheckin(), mood: 4, energy: 7, social: 6, light: "open", share_state: true,
    needs: ["carinho", "conversa", "romance"], note: "Vamos fazer algo leve hoje? 💛", share_note: true,
  }];
  const schedule = {
    daily_time: "19:00", summary_time: "21:00", date_days_iso: 6, date_time: "16:00",
    question_days_iso: 1, question_time: "19:00", anniversary: null, anniversary_time: "09:00",
  };
  let entries = [{
    id: "demo-capsule", kind: "capsule", owner: 0, opens_on: datePlus(day, 10),
    created_at: new Date().toISOString(), body: "Nossas memórias ficam aqui.",
  }, {
    id: "demo-gratitude", kind: "gratitude", owner: 1, opens_on: null,
    created_at: new Date(Date.now() - 60_000).toISOString(), body: "Obrigado por me fazer rir no meio de um dia corrido. 🌿",
  }];
  let signalLog = [];
  const connect = () => ({ user: { id: "demo-" + active } });

  function snapshot() {
    if (!hasPair) return { day, pair: null };
    const own = checks[active];
    const other = checks[1 - active];
    return structuredClone({
      day, pair: { id: "demo", has_partner: true, partner_name: people[1 - active].nickname, schedule },
      profile: people[active], own,
      duo: {
        matches: (own?.needs ?? []).filter((item) => other?.needs.includes(item)).sort(),
        partner: other?.share_state || other?.share_note ? {
          mood: other.share_state ? other.mood : null, energy: other.share_state ? other.energy : null,
          light: other.share_state ? other.light : null, social: other.share_state ? other.social : null,
          note: other.share_note ? other.note : null,
        } : null,
      },
      week: [6, 5, 4, 3, 2, 1, 0].map((offset) => ({
        day: datePlus(day, -offset),
        own: offset ? { energy: [0, 6, 4, 7, 5, 8, 5][offset], mood: [0, 4, 3, 4, 2, 5, 3][offset] } : own,
        partner: offset ? { energy: [0, 5, 6, 4, 7, 6, 9][offset], mood: [0, 3, 4, 3, 4, 4, 5][offset] }
          : other?.share_state ? { mood: other.mood, energy: other.energy } : null,
      })),
      pattern: null,
      signals: signalLog.map(({ owner, ...signal }) => ({ ...signal, mine: owner === active })),
    });
  }

  async function rpc(operation, args = {}) {
    const values = Object.fromEntries(Object.entries(args).map(([key, value]) => [key.slice(2), value]));
    switch (operation) {
      case "snapshot": return snapshot();
      case "save_checkin":
        if (checks[active] && !values.pause && values.needs.some((item) => !checks[active].needs.includes(item))) {
          throw new Error("needs_already_saved");
        }
        checks[active] = { ...values, paused: values.pause, needs: values.pause ? [] : values.needs };
        break;
      case "wall":
        return entries.slice(0, 20).map(({ owner, body, ...entry }) => ({
          ...entry, mine: owner === active, author: people[owner].nickname,
          locked: Boolean(entry.opens_on && entry.opens_on > day),
          body: entry.opens_on && entry.opens_on > day ? null : body,
        }));
      case "post_wall":
        entries.unshift({ ...values, owner: active, created_at: new Date().toISOString() });
        break;
      case "delete_wall":
        entries = entries.filter((entry) => entry.id !== values.id || entry.owner !== active);
        break;
      case "send_signal":
        signalLog.unshift({ ...values, owner: active, created_at: new Date().toISOString() });
        break;
      case "update_profile": {
        const { name, ...preferences } = values;
        Object.assign(people[active], { nickname: name, ...preferences });
        break;
      }
      case "update_schedule":
        Object.assign(schedule, values);
        break;
      case "delete_pair":
        hasPair = false;
        checks.fill(null);
        signalLog = [];
        entries = [];
        break;
      case "create_pair":
      case "join_pair":
        hasPair = true;
        people[active].nickname = values.name;
        return { ok: true, code: "0000-0000-0000-0000" };
      default:
        throw new Error("preview_unavailable");
    }
  }

  return { rpc, connect, switchPerson: () => { active = 1 - active; return connect(); } };
}

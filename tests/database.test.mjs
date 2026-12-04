import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const jo = "00000000-0000-4000-8000-000000000001";
const ju = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const signalId = "00000000-0000-4000-8000-000000000004";
const capsuleId = "00000000-0000-4000-8000-000000000005";
const endpoint = "https://fcm.googleapis.com/fcm/send/fictitious";
const db = new PGlite();

async function runAs(user, sql, args = [], role = "authenticated") {
  return db.transaction(async (tx) => {
    if (!["authenticated", "anon", "service_role"].includes(role)) throw new Error("Invalid test role");
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    return tx.query(sql, args);
  });
}

async function rpc(user, call, args = [], role) {
  return (await runAs(user, "select public." + call + " as value", args, role)).rows[0].value;
}

const snapshot = (user) => rpc(user, "sintonia_snapshot()");
const revision = async (user) => (await runAs(user, "select revision from public.sintonia_events")).rows[0]?.revision;
const checkin = (user, day, needs, { state = false, note = "", shareNote = false, pause = false } = {}) =>
  rpc(user, "sintonia_save_checkin($1::date,3::smallint,6::smallint,5::smallint,'open',$2::text[],$3,$4,$5,$6)",
    [day, needs, state, note, shareNote, pause]);

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth to anon, authenticated, service_role;
    create publication supabase_realtime;
  `);
  for (const file of ["20261204000100_sintonia.sql", "20261204000200_web_push.sql"]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"));
  }
  await db.query("insert into auth.users values ($1), ($2), ($3)", [jo, ju, third]);
});
after(() => db.close());

test("invite is single use, rotated correctly, and requires authenticated users", async () => {
  await assert.rejects(rpc(null, "sintonia_snapshot()", [], "anon"), /permission denied/);
  const { code: old } = await rpc(jo, "sintonia_create_pair('Pessoa A')");
  const { code } = await rpc(jo, "sintonia_rotate_invite()");
  assert.match(code, /^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$/);
  assert.equal((await rpc(ju, "sintonia_join_pair('Pessoa B',$1)", [old])).ok, false);
  assert.equal((await rpc(ju, "sintonia_join_pair('Pessoa B',$1)", [code])).ok, true);
  assert.equal((await rpc(third, "sintonia_join_pair('Outra pessoa',$1)", [code])).ok, false);
  assert.equal((await snapshot(third)).pair, null);
  assert.equal((await snapshot(ju)).pair.partner_name, "Pessoa A");
  assert.equal((await runAs(third, "select * from public.sintonia_events")).rows.length, 0);
  assert.equal((await runAs(ju, "select * from public.sintonia_events")).rows.length, 1);
  assert.deepEqual((await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime'")).rows,
    [{ tablename: "sintonia_events" }]);
});

test("unilateral choices stay private and the partner receives no change marker", async () => {
  const initial = await revision(ju);
  const { day } = await snapshot(jo);
  await checkin(jo, day, ["romance", "intimidade", "conversa"], { note: "Recado ainda privado" });
  assert.equal(await revision(ju), initial);
  const other = await snapshot(ju);
  assert.deepEqual(other.duo, { partner: null, matches: [] });
  assert.doesNotMatch(JSON.stringify(other), /romance|intimidade|Recado ainda privado/);
  assert.equal(other.week.at(-1).partner, null);
  await assert.rejects(runAs(ju, "select * from sintonia_private.checkins"), /permission denied/);
  await assert.rejects(runAs(third, "update public.sintonia_events set revision=gen_random_uuid()"), /permission denied/);
});

test("mutual choices, opt-in sharing and immediate withdrawal use only the projection", async () => {
  const { day } = await snapshot(ju);
  await checkin(ju, day, ["intimidade", "colo"], { state: true, note: "Oi!", shareNote: true });
  const received = await snapshot(jo);
  assert.deepEqual(received.duo.matches, ["intimidade"]);
  assert.deepEqual(received.duo.partner, { mood: 3, energy: 6, social: 5, light: "open", note: "Oi!" });
  assert.deepEqual(received.week.at(-1).partner, { mood: 3, energy: 6 });
  assert.doesNotMatch(JSON.stringify(received.duo), /colo|romance|paused|needs/);
  await assert.rejects(checkin(ju, day, ["intimidade", "romance"]), /needs_already_saved/);
  await checkin(ju, day, [], { pause: true });
  const after = await snapshot(jo);
  assert.deepEqual(after.duo, { matches: [], partner: null });
  assert.equal(after.week.at(-1).partner, null);
  await assert.rejects(checkin(ju, "2000-01-01", []), /day_changed/);
});

test("future capsule text stays on the server and only its author can delete it", async () => {
  await rpc(ju, "sintonia_post_wall($1,'capsule','Mensagem do futuro',(statement_timestamp() at time zone 'America/Sao_Paulo')::date + 1)", [capsuleId]);
  for (const user of [jo, ju]) {
    const entries = await rpc(user, "sintonia_wall()");
    assert.equal(entries[0].locked, true);
    assert.equal(entries[0].body, null);
  }
  assert.deepEqual(await rpc(third, "sintonia_wall()"), []);
  await rpc(jo, "sintonia_delete_wall($1)", [capsuleId]);
  assert.equal((await rpc(ju, "sintonia_wall()")).length, 1);
  await db.query("update sintonia_private.wall set opens_on=sintonia_private.today() where id=$1", [capsuleId]);
  assert.equal((await rpc(jo, "sintonia_wall()"))[0].body, "Mensagem do futuro");
});

test("push validates endpoints, deduplicates and leases delivery only to the service role", async () => {
  const subscribe = (url) => rpc(ju, "sintonia_subscribe($1,$2,$3)", [url, "A".repeat(87), "A".repeat(22)]);
  await assert.rejects(subscribe("https://fcm.googleapis.com.evil.example/secret"), /invalid_push_device/);
  await subscribe(endpoint);
  await rpc(jo, "sintonia_send_signal($1,'hug')", [signalId]);
  await rpc(jo, "sintonia_send_signal($1,'hug')", [signalId]);
  assert.equal((await snapshot(ju)).signals.length, 1);
  await assert.rejects(runAs(ju, "select * from public.sintonia_push_claim()"), /permission denied/);
  assert.equal(await rpc(jo, "sintonia_device_status($1)", [endpoint]), false);
  await rpc(ju, "sintonia_update_profile('Pessoa B',false,false,false,false,false,false)");
  const muted = await runAs(null, "select * from public.sintonia_push_claim()", [], "service_role");
  assert.equal(muted.rows.length, 0);
  await rpc(ju, "sintonia_update_profile('Pessoa B',false,false,false,false,false,true)");
  const first = await runAs(null, "select * from public.sintonia_push_claim()", [], "service_role");
  const duplicate = await runAs(null, "select * from public.sintonia_push_claim()", [], "service_role");
  assert.equal(first.rows.length, 1);
  assert.equal(duplicate.rows.length, 0);
  assert.equal(first.rows[0].kind, "signal");
  await rpc(null, "sintonia_push_finish($1,$2,'gone')", [first.rows[0].id, first.rows[0].lease_token], "service_role");
  assert.equal(await rpc(ju, "sintonia_device_status($1)", [endpoint]), false);
});

test("shared schedules deduplicate daily reminders and opt out after checking in", async () => {
  await rpc(ju, "sintonia_subscribe($1,$2,$3)", [endpoint, "A".repeat(87), "A".repeat(22)]);
  await rpc(ju, "sintonia_update_profile('Pessoa B',true,true,false,false,false,true)");
  await db.exec(`update sintonia_private.couples set
    daily_time = (statement_timestamp() at time zone 'America/Sao_Paulo')::time,
    summary_time = (statement_timestamp() at time zone 'America/Sao_Paulo')::time`);
  await rpc(null, "sintonia_push_tick()", [], "service_role");
  await rpc(null, "sintonia_push_tick()", [], "service_role");
  assert.deepEqual((await db.query("select kind from sintonia_private.push_jobs")).rows, [{ kind: "summary" }]);
});

test("confirmed deletion clears both histories and removes the pair from both accounts", async () => {
  await assert.rejects(rpc(jo, "sintonia_delete_pair('NÃO')"), /confirm_delete/);
  await rpc(jo, "sintonia_delete_pair('APAGAR')");
  assert.equal((await snapshot(ju)).pair, null);
  assert.equal((await snapshot(jo)).pair, null);
  for (const table of ["couples", "profiles", "checkins", "wall", "invites", "signals", "subscriptions", "push_jobs"]) {
    const result = await db.query("select count(*)::int as count from sintonia_private." + table);
    assert.equal(result.rows[0].count, 0, table);
  }
});

// Writes public/sample/ — the sample logbook the Worker serves at /api/sample
// (NS-64). Run with: npm run sample:generate
//
// The logbook (logbook.mjs) is built through the app's own API on a scratch
// database, its telemetry cut by the importer's own channel builder, and then
// read back through a real coach grant: the files are whatever the API answers
// a coach, with the event and session notes — which a coach isn't sent — put
// back. So a change to a response shape is picked up by running this again,
// and never by editing the files.
//
// Deterministic: seeded laps, fixed dates (moved when served, src/lib/sample.ts)
// and one fixed `updated_at`, so a run with nothing changed changes nothing.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sessionBody } from "../../promo/demo/seed.mjs";
import { apiClient, execSql, freshDatabase, newToken, signIn, startWorker } from "../../promo/lib/worker.mjs";
import { loadSampleRaceway, SAMPLE_RACEWAY } from "./circuit.mjs";
import * as LB from "./logbook.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PERSIST = path.join(HERE, ".persist");
const OUT = path.resolve(HERE, "../../public/sample");

const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
const parseLap = (s) => {
  const [m, rest] = s.split(":");
  return Math.round((Number(m) * 60 + Number(rest)) * 1000);
};

const circuit = loadSampleRaceway();
freshDatabase(PERSIST);

// The reader is an ordinary account made in SQL, as the API tests make theirs.
const reader = newToken();
const expires = Date.now() + 86_400_000;
execSql(
  `INSERT INTO users (id, email, name) VALUES (100, '${LB.COACH.email}', '${LB.COACH.name}');
   INSERT INTO auth_sessions (token, user_id, expires_at) VALUES ('${reader.hash}', 100, ${expires});`,
  PERSIST
);

const { worker, base } = await startWorker({ ...LB.DRIVER, persist: PERSIST });
try {
  const api = apiClient(base, await signIn(base));
  await api("POST", "/auth/dev/entitlement", { pro: true });

  for (const v of LB.VEHICLES) await api("POST", "/vehicles", v);

  let seed = 1;
  for (const e of LB.EVENTS) {
    const { id } = await api("POST", "/events", {
      start_date: addDays(LB.BASE_DATE, -e.back), days: e.days, track_name: e.track, club: LB.CLUB,
      run_group: e.group, car: e.car, conditions: e.conditions, temp_f: e.temp_f ?? null,
      best_time_ms: e.best ? parseLap(e.best) : null, notes: e.notes,
    });
    for (const s of e.sessions ?? []) {
      const { body } = sessionBody(circuit, {
        car: LB.S2000_SIM, skill: s.skill, laps: s.form.length, seed: seed++, startTod: s.hour * 3600,
        ambientC: s.ambientC, odometerKm: 100_000, label: s.label, file: "", trouble: false,
        lapSkill: (lap) => s.form[lap - 1],
      });
      await api("POST", `/events/${id}/sessions`, { ...body, notes: s.notes });
    }
  }
  const goalTrack = (await api("GET", "/tracks")).find((t) => t.name === LB.GOAL.track);
  await api("PUT", `/tracks/${goalTrack.id}`, { goal_ms: parseLap(LB.GOAL.lap) });

  const invite = await api("POST", "/coaching/invites", {});
  const coach = apiClient(base, reader.token);
  await coach("POST", `/coaching/invites/${invite.url.split("/coach/")[1]}/accept`, {});
  const { user } = await api("GET", "/me");
  const read = (p) => coach("GET", `/students/${user.id}${p}`);

  // The track totals are read before the upcoming event exists: the server
  // counts an event once its date has passed, and the file's upcoming date is
  // in the past on the day this runs.
  const tracks = await read("/tracks");
  await api("POST", "/events", {
    start_date: addDays(LB.BASE_DATE, LB.UPCOMING_DAYS), days: LB.UPCOMING.days, track_name: LB.UPCOMING.track,
    club: LB.CLUB, run_group: LB.UPCOMING.group, car: LB.UPCOMING.car,
  });

  const own = await api("GET", "/events");
  const notesOf = new Map(own.map((e) => [e.id, e.notes]));
  const events = (await read("/events")).map((e) => ({ ...e, notes: notesOf.get(e.id) }));
  const { profile, ...who } = await read("/me/profile");

  const files = {
    profile: { ...who, id: 0, picture: null, pro: true, profile },
    tracks,
    vehicles: await read("/vehicles"),
    events,
  };
  for (const e of events) {
    const mine = await api("GET", `/events/${e.id}`);
    const detail = await read(`/events/${e.id}`);
    const sessionNotes = new Map(mine.sessions.map((s) => [s.id, s.notes]));
    files[`event-${e.id}`] = {
      ...detail,
      notes: mine.notes,
      sessions: detail.sessions.map((s) => ({ ...s, notes: sessionNotes.get(s.id) })),
    };
  }

  // One `updated_at` for everything: the base date, moved when served.
  const stamp = Date.parse(LB.BASE_DATE);
  const settle = (key, value) => (key === "updated_at" ? stamp : value);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  let total = 0;
  for (const [name, body] of Object.entries(files)) {
    const text = JSON.stringify(body, settle) + "\n";
    writeFileSync(path.join(OUT, `${name}.json`), text);
    total += text.length;
    console.log(`${name}.json  ${(text.length / 1024).toFixed(1)} KB`);
  }
  console.log(`public/sample/  ${(total / 1024).toFixed(0)} KB; best at ${SAMPLE_RACEWAY}: ${tracks.find((t) => t.name === SAMPLE_RACEWAY).best_ms} ms`);
} finally {
  await worker.dispose();
}

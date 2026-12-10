import { describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { createEvent, signedInUser } from "./helpers";
import { LAP_MS, TOP, circleSamples, deviceLaps } from "../samples-fixture";

const path = (eventId: number) => `/events/${eventId}/sessions/telemetry`;

describe("POST /api/events/:id/sessions/telemetry", () => {
  it("turns raw samples into a session with laps, a racing line and channels", async () => {
    const { api } = await signedInUser();
    const eventId = await createEvent(api);
    const res = await api("POST", path(eventId), {
      label: "Session 2",
      notes: "from the lap timer",
      samples: circleSamples(),
      laps: deviceLaps(3),
      meta: { ambientC: 24 },
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      laps: [LAP_MS, LAP_MS, LAP_MS],
      timing: "laps",
      channels: ["speed", "rpm", "throttle"],
      trace: true,
    });

    const row = await env.DB.prepare("SELECT label, notes, trace, trace_geo, channels, ambient_c FROM sessions WHERE id = ?")
      .bind(res.body.id)
      .first<{ label: string; notes: string; trace: string; trace_geo: string; channels: string; ambient_c: number }>();
    expect(row!.label).toBe("Session 2");
    expect(row!.notes).toBe("from the lap timer");
    expect(JSON.parse(row!.trace).length).toBeGreaterThan(100);
    expect(JSON.parse(row!.trace_geo)).toEqual({ lat: expect.closeTo(37.5, 5), lon: expect.closeTo(-79.1966, 3) });
    const channels = JSON.parse(row!.channels);
    expect(channels.laps).toHaveLength(3);
    expect(channels.laps[0].rpm.length).toBe(channels.laps[0].speed.length);
    // the conditions trigger reads meta, as it does for an imported file
    expect(row!.ambient_c).toBe(24);

    // the laps carry a channel entry of the same time, so they are device-timed
    const laps = await env.DB.prepare("SELECT lap_num, time_ms, device_timed FROM laps WHERE session_id = ? ORDER BY lap_num")
      .bind(res.body.id)
      .all();
    expect(laps.results).toEqual([1, 2, 3].map((n) => ({ lap_num: n, time_ms: LAP_MS, device_timed: 1 })));
  });

  it("times laps from a start/finish point, then from the track's own line", async () => {
    const { api } = await signedInUser();
    const first = await createEvent(api, { start_date: "2026-05-01" });
    const a = await api("POST", path(first), { samples: circleSamples(), start_finish: TOP });
    expect(a.status).toBe(201);
    expect(a.body.timing).toBe("start_finish");
    expect(a.body.laps).toHaveLength(3);

    // a later day at the same track, sent with no timing at all
    const second = await createEvent(api, { start_date: "2026-06-01" });
    const b = await api("POST", path(second), { samples: circleSamples() });
    expect(b.status).toBe(201);
    expect(b.body.timing).toBe("track");
    expect(b.body.laps).toHaveLength(3);
    for (const ms of b.body.laps) expect(Math.abs(ms - LAP_MS)).toBeLessThan(20);
  });

  it("answers 422 when nothing can time the laps", async () => {
    const { api } = await signedInUser();
    const eventId = await createEvent(api);
    const res = await api("POST", path(eventId), { samples: circleSamples() });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/send laps or start_finish/);
    const far = await api("POST", path(eventId), { samples: circleSamples(), start_finish: { lat: 37.6, lon: -79.2 } });
    expect(far.status).toBe(422);
    expect(far.body.error).toMatch(/from the driven line/);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE event_id = ?").bind(eventId).first())!.n).toBe(0);
  });

  it("answers 400 with the field at fault", async () => {
    const { api } = await signedInUser();
    const eventId = await createEvent(api);
    const s = circleSamples({ laps: 1 });
    const res = await api("POST", path(eventId), { samples: { ...s, brake: s.t.map(() => -5) }, laps: deviceLaps(1) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("samples.brake[0] is -5; it must be between 0 and 100");
  });

  it("is 404 for another driver's event", async () => {
    const { api } = await signedInUser();
    const { api: other } = await signedInUser();
    const eventId = await createEvent(other);
    const res = await api("POST", path(eventId), { samples: circleSamples(), laps: deviceLaps(3) });
    expect(res.status).toBe(404);
  });

  it("takes a personal API token, with room for a long session's samples", async () => {
    const { api } = await signedInUser();
    const eventId = await createEvent(api);
    const { token } = (await api("POST", "/me/tokens", { name: "Lap timer" })).body;
    const send = (p: string, body: unknown) =>
      SELF.fetch(`https://example.com/api${p}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    // 25 Hz for twelve laps: about 1.4 MB, over the 1 MiB every other token route takes
    const body = { samples: circleSamples({ laps: 12, hz: 25 }), start_finish: TOP };
    expect(JSON.stringify(body).length).toBeGreaterThan(1024 * 1024);
    const res = await send(path(eventId), body);
    expect(res.status).toBe(201);
    expect(((await res.json()) as { laps: number[] }).laps).toHaveLength(11);
    expect((await send(`/events/${eventId}/sessions`, { label: "x", notes: "y".repeat(1024 * 1024) })).status).toBe(413);
  });
});

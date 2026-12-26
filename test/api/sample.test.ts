import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { SAMPLE_EVENT_FILES } from "../../src/routes/sample";
import { apiClient, signedInUser } from "./helpers";

// The sample logbook (NS-64): files served without a session, and nothing in
// anyone's logbook to show for having looked at them.

const anon = apiClient();
const DAY = 86_400_000;
const isoDay = (offset = 0) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

describe("the sample logbook", () => {
  it("answers every route with no session, cacheable for an hour", async () => {
    for (const path of ["/me/profile", "/tracks", "/events", "/vehicles", ...[...SAMPLE_EVENT_FILES.keys()].map((id) => `/events/${id}`)]) {
      const res = await anon("GET", `/sample${path}`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("Cache-Control"), path).toBe("public, max-age=3600");
    }
    expect((await anon("GET", "/sample/me/profile")).body).toEqual({ id: 0, name: "Jordan Reyes", picture: null, pro: true, profile: null });
  });

  it("serves dates that are recent today", async () => {
    const events = (await anon("GET", "/sample/events")).body as { id: number; start_date: string; updated_at: number }[];
    const past = events.filter((e) => e.start_date <= isoDay());
    const upcoming = events.filter((e) => e.start_date > isoDay());
    const newest = past.map((e) => e.start_date).sort().at(-1)!;
    expect(newest >= isoDay(-15) && newest <= isoDay(-7)).toBe(true);
    expect(upcoming).toHaveLength(1);
    const detail = (await anon("GET", `/sample/events/${upcoming[0].id}`)).body;
    expect(detail.start_date).toBe(upcoming[0].start_date);
    expect(detail.updated_at).toBe(upcoming[0].updated_at);
    const tracks = (await anon("GET", "/sample/tracks")).body as { last_date: string }[];
    expect(tracks.map((t) => t.last_date).sort().at(-1)).toBe(newest);
  });

  it("filters the events by track", async () => {
    const tracks = (await anon("GET", "/sample/tracks")).body as { id: number; event_count: number }[];
    for (const t of tracks) {
      const { body } = await anon("GET", `/sample/events?track_id=${t.id}`);
      expect(body.length).toBeGreaterThanOrEqual(t.event_count);
      expect(new Set(body.map((e: { track_id: number }) => e.track_id))).toEqual(new Set([t.id]));
    }
    expect((await anon("GET", "/sample/events?track_id=999")).body).toEqual([]);
  });

  it("is a 404 for anything else, signed in or not", async () => {
    const { api } = await signedInUser();
    for (const client of [anon, api]) {
      for (const path of ["", "/me", "/garage", "/events/999", "/events/1.json", "/events/..%2Fprofile", "/tracks/1", "/tracks/1/corners", "/tracks/1/setups", "/clips/1/url", "/car-catalog", "/export/json"]) {
        expect((await client("GET", `/sample${path}`)).status, path).toBe(404);
      }
      for (const [method, path] of [["POST", "/events"], ["PUT", "/events/1"], ["DELETE", "/events/1"], ["POST", "/tracks"], ["PUT", "/me/profile"], ["DELETE", "/vehicles/1"]] as const) {
        expect((await client(method, `/sample${path}`, method === "DELETE" ? undefined : {})).status, `${method} ${path}`).toBe(404);
      }
    }
  });

  it("isn't under the coach mount or open to an API token", async () => {
    const { api, id } = await signedInUser();
    expect((await api("GET", `/students/${id}/sample/events`)).status).toBe(404);
    const token = await api("POST", "/me/tokens", { name: "script" });
    const res = await SELF.fetch("https://example.com/api/sample/events", { headers: { Authorization: `Bearer ${token.body.token}` } });
    expect(res.status).toBe(403);
  });

  it("leaves the logbook of whoever opened all of it exactly as it was", async () => {
    const { api, token, id } = await signedInUser();
    const own = async () => {
      const out: string[] = [];
      for (const path of ["/me", "/events", "/tracks", "/vehicles", "/export/events.csv", "/export/laps.csv"]) {
        const res = await SELF.fetch(`https://example.com/api${path}`, { headers: { Cookie: `session=${token}` } });
        expect(res.status, path).toBe(200);
        out.push(await res.text());
      }
      return out;
    };
    const rows = async () =>
      (await env.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM events) AS events, (SELECT COUNT(*) FROM tracks) AS tracks, (SELECT COUNT(*) FROM vehicles) AS vehicles"
      ).first());
    const [before, rowsBefore] = [await own(), await rows()];
    for (const path of ["/me/profile", "/tracks", "/events", "/vehicles", ...[...SAMPLE_EVENT_FILES.keys()].map((n) => `/events/${n}`)])
      expect((await api("GET", `/sample${path}`)).status).toBe(200);
    expect(await own()).toEqual(before);
    expect(await rows()).toEqual(rowsBefore);
    expect((await api("GET", "/events")).body).toEqual([]);
    expect(id).toBeGreaterThan(0);
  });
});

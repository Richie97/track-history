import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  comparePairQuery, cornerComparePair, cornerRow, cornerSegmentPoints, cornersPanelHtml, fmtCornerTime,
  trendEmptyText, trendFooterText, trendHeadlineItems, trendMapGeometry, trendSparkSvg, trendSummaryText,
} from "../../public/js/corner-trends-view.js";

// The route's own answer, as the golden pins it — with the ids the generator
// normalises to 1 put back, since the panel tells events and laps apart by id.
const golden = () => {
  const { body } = JSON.parse(readFileSync(new URL("../../contracts/golden/track-corners.json", import.meta.url), "utf8"));
  body.events.forEach((e, i) => Object.assign(e, { event_id: 11 + i, session_id: 21 + i, lap_id: 31 + i }));
  for (const c of body.corners) c.best_event_id = body.events.find((e, i) => c.visits[i]?.time_ms === c.best_time_ms).event_id;
  return body;
};

const opts = { units: "us", conditionsText: (e) => e.conditions ?? "", compareHref: (q) => `#/track/1/lap-compare?${q}` };

describe("corner trends panel", () => {
  it("formats a corner's time in seconds", () => {
    expect(fmtCornerTime(6210)).toBe("6.21 s");
    expect(fmtCornerTime(7400)).toBe("7.40 s");
    expect(fmtCornerTime(12863, { unit: false })).toBe("12.86");
    expect(fmtCornerTime(61500)).toBe("1:01.5");
    expect(fmtCornerTime(null)).toBe("—");
  });

  it("reads a row from the first and latest dry visit that covered the corner", () => {
    const d = golden();
    const t1 = cornerRow(d.corners[0], d.events);
    expect(t1.first.min_speed_kph).toBe(79.3);
    expect(t1.latest.time_ms).toBe(12863);
    expect(t1.times).toEqual([13817, 12863]); // the wet middle visit stays out of the row
    expect(t1.status).toBe("best");
    // T2's middle visit is null: it is skipped, not drawn as a zero.
    const t2 = cornerRow(d.corners[1], d.events);
    expect(t2.times).toEqual([12117, 12153]);
    expect(t2.status).toBe("+0.04s");
  });

  it("shows the route's numbers in the account's units", () => {
    const d = golden();
    const us = cornersPanelHtml(d, opts);
    expect(us).toContain("49 → 54 mph"); // 79.3 and 87.2 km/h
    expect(us).toContain("13.82 → 12.86 s");
    const metric = cornersPanelHtml(d, { ...opts, units: "metric" });
    expect(metric).toContain("79 → 87 km/h");
    for (const c of d.corners) expect(us).toContain(`data-corner="${c.n}"`);
  });

  it("names the headline pair, a gain as time coming off", () => {
    const items = trendHeadlineItems(golden());
    expect(items.map((i) => [i.key, i.n])).toEqual([["gained", 1], ["left", 2]]);
    expect(items[0].value).toMatch(/^-0\.95s since /);
    expect(items[1].value).toBe("+0.04s off your own best");
    expect(trendHeadlineItems({ ...golden(), headline: { most_gained: null, most_left: null } })).toEqual([]);
  });

  it("links the compare to the latest dry lap against the best, or the first when the latest is the best", () => {
    const d = golden();
    // T1's best is the latest visit: compared with the first dry visit.
    const t1 = cornerComparePair(d.corners[0], d.events);
    expect([t1.latest.lap_id, t1.other.lap_id, t1.against]).toEqual([33, 31, "first"]);
    const t2 = cornerComparePair(d.corners[1], d.events);
    expect([t2.latest.lap_id, t2.other.lap_id, t2.against]).toEqual([33, 31, "best"]);
    expect(comparePairQuery(t2)).toBe("a=lap:33&b=lap:31");
    const html = cornersPanelHtml(d, opts);
    expect(html).toContain('href="#/track/1/lap-compare?a=lap:33&amp;b=lap:31"');
    expect(html.match(/Compare these laps/g)).toHaveLength(2);
    expect(html).toContain("against your best here");
    expect(html).toContain("against your first visit");
  });

  it("never compares against a wet visit, and falls back to every visit with no dry one", () => {
    const d = golden();
    d.events[2].conditions = "wet";
    d.events[1].conditions = "dry";
    // T2: visits are [dry, null, wet] — one dry visit, nothing to compare.
    expect(cornerComparePair(d.corners[1], d.events)).toBeNull();
    expect(cornerRow(d.corners[1], d.events).times).toEqual([12117]);
    for (const e of d.events) e.conditions = "damp";
    expect(cornerRow({ ...d.corners[1], left_ms: null }, d.events)).toMatchObject({ times: [12117, 12153], status: "" });
  });

  it("marks wet events and says how many events were left out and why", () => {
    const d = golden();
    const html = cornersPanelHtml(d, opts);
    expect(html).toContain('class="ct-wet"');
    expect(trendFooterText(d)).toBe("3 events · 1 left out (lap length didn't match)");
    expect(html).toContain("Corner numbers are the app's own for this track");
    expect(trendFooterText({ events: [{}], excluded: [{ reason: "length" }, { reason: "new_reason" }, { reason: "length" }] }))
      .toBe("1 event · 3 left out (lap length didn't match; couldn't be lined up)");
  });

  it("is collapsed by default, saying what is inside, and opens when asked", () => {
    const d = golden();
    const closed = cornersPanelHtml(d, opts);
    expect(closed).toMatch(/^<details class="chart-card corner-trends" id="corner-trends">/);
    expect(trendSummaryText(d)).toBe(`Corvette C7 · ${d.corners.length} corners · ${d.events.length} events`);
    expect(closed).toContain(`<span class="ga-count">${trendSummaryText(d)}</span>`);
    expect(cornersPanelHtml(d, { ...opts, open: true })).toMatch(/^<details class="chart-card corner-trends" id="corner-trends" open>/);
    // The picker is in the body: a control in the summary would fight the toggle.
    d.vehicles.push({ vehicle_id: null, name: null, events: 2 });
    const summary = cornersPanelHtml(d, opts).match(/<summary>[\s\S]*?<\/summary>/)[0];
    expect(summary).not.toContain("<select");
    expect(trendSummaryText({ vehicles: [], events: [], corners: [] })).toBe("no trend yet");
    expect(trendSummaryText({ vehicle_id: null, vehicles: [{ vehicle_id: null, name: null }], events: [{}], corners: [{}] }))
      .toBe("No car linked · 1 corner · 1 event");
  });

  it("offers the car picker only with more than one car", () => {
    const d = golden();
    expect(cornersPanelHtml(d, opts)).not.toContain("data-ct-car");
    d.vehicles.push({ vehicle_id: null, name: null, events: 2 });
    const html = cornersPanelHtml(d, opts);
    expect(html).toContain('<option value="1" selected>Corvette C7 (4)</option>');
    expect(html).toContain('<option value="none">No car linked (2)</option>');
  });

  it("shows the empty state with what is missing under two usable events", () => {
    const one = { vehicles: [{ vehicle_id: 1, name: "Car", events: 1 }], events: [{}], excluded: [], corners: [] };
    expect(trendEmptyText(one)).toBe(
      "Only one event here has telemetry that can be used. A trend needs one more: import or record a session at another event."
    );
    const html = cornersPanelHtml(one, opts);
    expect(html).toContain('class="empty empty-compact"');
    expect(html).not.toContain("ct-row");
    expect(trendEmptyText({ vehicles: [], events: [], excluded: [], corners: [] })).toMatch(/No event at this track has telemetry yet/);
    expect(
      trendEmptyText({ vehicles: [{}, {}], events: [{}], excluded: [{ reason: "length" }], corners: [] })
    ).toBe(
      "Only one event here in this car has telemetry that can be used. A trend needs one more: import or record a session at another event in the same car. 1 was left out (lap length didn't match)."
    );
  });

  it("escapes what the account typed", () => {
    const d = golden();
    d.vehicles = [{ vehicle_id: 1, name: "<b>C7</b>", events: 4 }];
    const html = cornersPanelHtml(d, { ...opts, conditionsText: () => "<i>wet</i>" });
    expect(html).not.toContain("<b>C7</b>");
    expect(html).not.toContain("<i>wet</i>");
  });

  it("cuts the corner's stretch out of the line", () => {
    const geo = trendMapGeometry({ points: [[0, 0], [100, 0], [200, 0], [300, 0]], distance_m: [0, 100, 200, 300] });
    const xs = (s) => s.split(" ").map((p) => Number(p.split(",")[0]));
    const seg = xs(cornerSegmentPoints(geo, { start_m: 50, end_m: 250 }));
    expect(seg).toHaveLength(4); // interpolated start, two trace points, interpolated end
    const full = xs(cornerSegmentPoints(geo, { start_m: 0, end_m: 300 }));
    expect(seg[0]).toBeCloseTo(full[0] + (full[full.length - 1] - full[0]) / 6, 0);
    expect(cornerSegmentPoints(geo, { start_m: 400, end_m: 500 })).toBe("");
    expect(trendMapGeometry(null)).toBeNull();
    expect(cornerSegmentPoints(null, { start_m: 0, end_m: 10 })).toBe("");
  });

  it("draws the map only when the response carries a line", () => {
    const d = golden();
    expect(cornersPanelHtml(d, opts)).toContain("data-ct-map-corner");
    expect(cornersPanelHtml(d, opts)).toMatch(/data-corner="1" data-seg="[\d., ]+"/);
    d.line = null;
    expect(cornersPanelHtml(d, opts)).not.toContain("data-ct-map");
  });

  it("draws a trend line from two visits up", () => {
    expect(trendSparkSvg([5000], "x")).toBe("");
    expect(trendSparkSvg([5000, 4800], "T1")).toContain("<polyline");
  });
});

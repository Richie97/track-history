import Foundation
import Testing

@testable import TrackEvolutionKit

/// The optionality rules from `withComputed` (`src/lib/stats.ts`) that are easy
/// to get wrong, pinned against real captured responses.
struct ModelTests {
    @Test func consistencyIsNilBelowThreeLaps() throws {
        let detail = try Goldens.decode(EventDetail.self, "event-detail-no-laps")
        #expect(detail.event.consistency == nil, "must be nil, never 0")
        #expect(detail.event.lapCount == 0)

        // Fewer than 3 laps can't hold 3 clean ones (NS-42)…
        let events = try Goldens.decode([Event].self, "events-list")
        #expect(events.filter { $0.lapCount < 3 }.allSatisfy { $0.consistency == nil })

        // …and the rich event, whose clean laps are known from its sessions, is
        // populated exactly when 3+ of them are clean. `lapCount` counts every
        // lap, the out-lap the fixture carries included, so it alone decides nothing.
        let rich = try Goldens.decode(EventDetail.self, "event-detail")
        let clean = rich.sessions.flatMap { LapStats.cleanLaps($0.laps.map(\.timeMs)) }
        #expect(clean.count >= 3, "fixture should include an event with 3+ clean laps")
        #expect(clean.count < rich.event.lapCount, "fixture should include a lap that isn't clean")
        #expect(rich.event.consistency != nil)
    }

    @Test func bestMsIsNilWithoutAManualBestOrAnyLaps() throws {
        let detail = try Goldens.decode(EventDetail.self, "event-detail-no-laps")
        #expect(detail.event.bestMs == nil)
        #expect(detail.event.bestTimeMs == nil)
        #expect(detail.event.lapBestMs == nil)
    }

    @Test func bestMsIsTheBetterOfTheManualBestAndTheLoggedLaps() throws {
        let events = try Goldens.decode([Event].self, "events-list")
        for event in events {
            let bests = [event.bestTimeMs, event.lapBestMs].compactMap { $0 }
            #expect(event.bestMs == bests.min(), "best_ms = MIN(manual, logged)")
        }
    }

    @Test func hoursIsNeverNilAndCarriesTheOverrideWhenSet() throws {
        let events = try Goldens.decode([Event].self, "events-list")
        #expect(!events.isEmpty)
        for event in events {
            #expect(event.hours > 0)
            if let override = event.trackHours {
                #expect(event.hours == override)
            } else if event.lapCount < 3 {
                // Sparse logging: the 1.25h/day estimate, rounded to 1dp.
                #expect(abs(event.hours - event.days * Garage.HOURS_PER_DAY) <= 0.051)
            }
        }
    }

    /// `days` is a REAL column (`migrations/0001_init.sql`) and the web event form
    /// steps by 0.5, so a Saturday-plus-Sunday-morning weekend is `1.5`. Modelling
    /// it as an `Int` doesn't lose the fraction — it throws, failing the decode of
    /// the whole events list for anyone who has logged a half day.
    @Test func fractionalDaysDecode() throws {
        let events = try Goldens.decode([Event].self, "events-list")
        var half = events[0]
        half.days = 1.5
        let json = try JSONEncoder().encode([half])
        let round = try JSONDecoder().decode([Event].self, from: json)
        #expect(round[0].days == 1.5)

        // And straight off the wire, which is the path that actually breaks.
        let wire = Data(#"[{"id":1,"track_id":1,"track_name":"VIR (Full)","start_date":"2026-05-01","days":0.5,"updated_at":0,"lap_count":0,"session_count":0,"hours":1}]"#.utf8)
        #expect(try JSONDecoder().decode([Event].self, from: wire)[0].days == 0.5)
    }

    @Test func eventDetailCarriesSessionsLapsAndSetups() throws {
        let detail = try Goldens.decode(EventDetail.self, "event-detail")
        #expect(detail.sessions.count == detail.event.sessionCount)
        #expect(detail.sessions.flatMap(\.laps).count == detail.event.lapCount)
        #expect(detail.setups.map(\.day) == [1, 2])
        #expect(detail.setups.first?.data.camber?.f == -3.2)
        #expect(detail.setups.first?.data.tpCold?.fl == 26)

        // Lap numbering is per session, starting at 1.
        for session in detail.sessions {
            #expect(session.laps.map(\.lapNum) == Array(1...session.laps.count))
        }

        // Two sessions carry channels — the imported one with its trace, and the
        // steering-fit fixture's bicycle-model lap (#223) without one; the rest
        // carry neither.
        let imported = detail.sessions.filter { $0.channels != nil }
        #expect(imported.count == 2)
        let traced = try #require(imported.first { $0.trace != nil })
        #expect(traced.channels?.dStepM == 20)
        #expect(traced.channels?.laps.first?.speed?.count == 12)
        #expect(traced.trace?.first == TracePoint(x: 400, y: 0, v: 30))
        #expect(imported.first { $0.trace == nil }?.channels?.laps.first?.yaw?.count == 24)
    }

    @Test func checklistIsDecodedAndOrderPreserved() throws {
        let detail = try Goldens.decode(EventDetail.self, "event-detail")
        #expect(detail.event.checklist?.count == 2)
        #expect(detail.event.checklist?.first == ChecklistItem(text: "Torque wheels", done: true))
        #expect(detail.event.checklist?.last?.done == false)
    }

    @Test func conditionsDecodeToKnownValuesButToleratesNewOnes() throws {
        let detail = try Goldens.decode(EventDetail.self, "event-detail")
        #expect(detail.event.conditions == .dry)

        // A value the server adds later must not break the whole event.
        let json = Data(#"{"conditions":"snow"}"#.utf8)
        struct Holder: Decodable { var conditions: Conditions? }
        #expect(try JSONDecoder().decode(Holder.self, from: json).conditions?.rawValue == "snow")
    }

    @Test func vehicleIsDefaultDecodesSQLitesZeroOrOne() throws {
        let vehicles = try Goldens.decode([Vehicle].self, "vehicles-list")
        #expect(vehicles.filter(\.isDefault).count == 1)
        #expect(vehicles.first?.isDefault == true)
        #expect(vehicles.last?.isDefault == false)
    }

    @Test func vehicleCarriesItsCatalogPickAndGeometry() throws {
        // The fixture's Corvette was picked from the catalog, so it carries the
        // link and the pre-filled numbers; the bare Miata carries nulls — both
        // shapes have to decode, and neither field may read as 0.
        let vehicles = try Goldens.decode([Vehicle].self, "vehicles-list")
        let corvette = try #require(vehicles.first { $0.name == "Corvette C7" })
        #expect(corvette.catalogId != nil)
        #expect(corvette.wheelbaseMm == 2710)
        #expect(corvette.steeringRatio == 16.25)
        let miata = try #require(vehicles.first { $0.name == "Miata" })
        #expect(miata.catalogId == nil)
        #expect(miata.wheelbaseMm == nil)
        #expect(miata.steeringRatio == nil)

        let garage = try Goldens.decode([GarageVehicle].self, "garage")
        #expect(garage.first { $0.name == "Corvette C7" }?.wheelbaseMm == 2710)
    }

    /// The car's own odometer (#192): a reading and a span on the linked car,
    /// an explicit null on the bare one.
    @Test func garageCarriesTheCarsOwnOdometer() throws {
        let garage = try Goldens.decode([GarageVehicle].self, "garage")
        let corvette = try #require(garage.first { $0.name == "Corvette C7" })
        let odometer = try #require(corvette.odometer)
        #expect(odometer.km > 70_000)
        #expect(odometer.readings == 2)
        #expect(odometer.otherCar == 0)
        // Every part on the car has a span; the rear pair that has never been
        // fitted (migration 0029) has neither a span nor a mount.
        #expect(corvette.parts.filter { $0.equipped == true }.allSatisfy { $0.odometer != nil })
        let spare = try #require(corvette.parts.first { $0.equipped == false })
        #expect(spare.kind == .tiresRear)
        #expect(spare.size == "275/40R17")
        #expect(spare.mounts == [])
        #expect(spare.odometer == nil)
        #expect(garage.first { $0.name == "Miata" }?.odometer == nil)
    }

    @Test func carCatalogRowsReadAsAPickerNeeds() throws {
        let cars = try Goldens.decode([CatalogCar].self, "car-catalog")
        #expect(cars.count > 20)
        let c7 = try #require(cars.first { $0.make == "Chevrolet" && $0.generation == "C7" })
        #expect(c7.displayName == "Chevrolet Corvette C7")
        #expect(c7.yearRange == "2014–2019")
        #expect(c7.wheelbaseMm == 2710)
        #expect(c7.steeringRatio == 16.25)
        #expect(c7.source.contains("Wikidata"))
        // A rack the maker only quotes as a range has no ratio, never a guess.
        let p992 = try #require(cars.first { $0.make == "Porsche" && $0.generation == "992" })
        #expect(p992.steeringRatio == nil)
        #expect(p992.yearRange == "2020–")
    }

    @Test func shareDataOmitsPrivateFields() throws {
        // The reduced public shape is modelled separately on purpose: if the
        // server ever leaked notes or per-lap data into it, this decode would
        // still pass but the round-trip test in GoldenContractTests would fail
        // on the unmodelled key. Here we simply pin what the public page shows.
        let share = try Goldens.decode(ShareData.self, "share-public")
        #expect(share.totals.events == 3)
        #expect(share.events.count == 3)
        #expect(share.tracks.count == 3)
        #expect(share.events.contains { $0.bestMs != nil })

        let body = try Goldens.body("share-public")
        let json = String(decoding: body, as: UTF8.self)
        for leaked in ["\"notes\"", "\"email\"", "\"checklist\"", "\"vehicle_id\"", "\"laps\""] {
            #expect(!json.contains(leaked), "public share payload must not carry \(leaked)")
        }
    }

    /// `series` (the retired track-card sparkline) is on its way out of the
    /// API: the tracks list and the share page must decode the day the server
    /// stops sending it.
    @Test func tracksAndTheSharePageDecodeWithoutSeries() throws {
        func strip(_ value: Any) -> Any {
            if let dict = value as? [String: Any] {
                return dict.filter { $0.key != "series" }.mapValues(strip)
            }
            if let list = value as? [Any] { return list.map(strip) }
            return value
        }
        func stripped(_ name: String) throws -> Data {
            let object = try JSONSerialization.jsonObject(with: try Goldens.body(name))
            return try JSONSerialization.data(withJSONObject: strip(object))
        }
        let tracks = try JSONDecoder().decode([Track].self, from: try stripped("tracks-list"))
        #expect(!tracks.isEmpty)
        #expect(tracks.allSatisfy { $0.series == nil })
        let share = try JSONDecoder().decode(ShareData.self, from: try stripped("share-public"))
        #expect(!share.tracks.isEmpty)
        #expect(share.tracks.allSatisfy { $0.series == nil })
    }

    /// Migration 0030: a mid-day swap writes the same point on both parts —
    /// the event it happened during and the last session before it.
    @Test func garageMountsCarryTheSwapPointAMidDaySwapHappenedAt() throws {
        let garage = try Goldens.decode([GarageVehicle].self, "garage")
        let parts = garage.flatMap(\.parts).filter { $0.kind == .tiresFront }
        let on = try #require(parts.first { $0.equipped == true }?.mounts?.first)
        let off = try #require(parts.first { $0.equipped == false }?.mounts?.first)
        let event = try #require(on.mountedEventId)
        let session = try #require(on.mountedAfterSessionId)
        #expect(on.removedEventId == nil && on.removedAfterSessionId == nil)
        #expect(off.mountedEventId == nil && off.mountedAfterSessionId == nil)
        #expect(off.removedEventId == event)
        #expect(off.removedAfterSessionId == session)
        #expect(off.removedOn == on.mountedOn)
    }

    @Test func garageWearEstimateKeepsItsSourceAndNulls() throws {
        let garage = try Goldens.decode([GarageVehicle].self, "garage")
        let parts = garage.flatMap(\.parts)
        let tires = try #require(parts.first { $0.kind == .tiresFront })
        #expect(tires.size == "255/40R17")
        #expect(tires.mounts?.first?.removedOn == nil)
        #expect(tires.wear.source == nil, "no expected life and no measurements → no projection")
        #expect(tires.wear.remainingHours == nil)
        #expect(tires.wear.pctUsed == nil)

        let pads = try #require(parts.first { $0.kind == .padsFront })
        #expect(pads.wear.source == .expected)
        #expect(pads.wear.expectedHours == 24)
        #expect(pads.wear.lastValue == 7.8)
        #expect(pads.measurements.count == 2)
        #expect(pads.wearLimit == 3)
    }
}

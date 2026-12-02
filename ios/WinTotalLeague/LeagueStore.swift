import Foundation
import SwiftUI

@MainActor
final class LeagueStore: ObservableObject {
    @Published private(set) var season: Season?
    @Published private(set) var teams: [String: Team] = [:]
    @Published private(set) var managers: [Manager] = []
    @Published private(set) var records: [String: TeamRecord] = [:]
    @Published private(set) var previousRanks: [UUID: Int] = [:]
    @Published private(set) var isLoading = false
    @Published var errorMessage: String?
    @Published var toast: String?

    @Published private(set) var isCommissioner = false
    @Published private(set) var isSignedIn = false

    private let api = SupabaseClient.shared
    private var userId: UUID?

    private static let managerColors = ["#BE185D", "#0E7490", "#4D7C0F", "#B45309", "#4338CA", "#A21CAF"]

    // MARK: Derived

    var teamList: [Team] { teams.values.sorted { $0.abbr < $1.abbr } }
    var rostersLocked: Bool { season?.rostersLocked ?? true }

    func wins(_ abbr: String?) -> Int {
        guard let abbr else { return 0 }
        return records[abbr]?.wins ?? 0
    }

    func total(of manager: Manager) -> Int {
        manager.teams.reduce(0) { $0 + wins($1) }
    }

    var standings: [StandingRow] {
        let totals = managers.map { ($0, total(of: $0)) }
        let ordered = totals.enumerated().sorted { a, b in
            a.element.1 != b.element.1 ? a.element.1 > b.element.1 : a.offset < b.offset
        }.map { $0.element }

        return ordered.map { manager, total in
            let rank = 1 + totals.filter { $0.1 > total }.count
            let tied = totals.filter { $0.1 == total }.count > 1
            let delta = previousRanks[manager.id].map { $0 - rank }
            return StandingRow(manager: manager, total: total, rank: rank, tied: tied, delta: delta)
        }
    }

    var lastUpdated: Date? {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        return records.values.compactMap { r -> Date? in
            guard let s = r.updatedAt else { return nil }
            return parser.date(from: s) ?? plain.date(from: s)
        }.max()
    }

    // MARK: Loading

    func start() async {
        if let id = await api.restoreSession() {
            userId = id
            isSignedIn = true
            await checkCommissioner()
        }
        await load()
    }

    func load() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let seasons: [Season] = try await api.get("seasons", query: ["is_current": "eq.true", "select": "*"])
            guard let current = seasons.first else {
                errorMessage = "No season is set up yet."
                return
            }
            let sid = "eq.\(current.id.uuidString)"

            async let teamRows: [Team] = api.get("teams", query: ["select": "*"])
            async let managerRows: [ManagerRow] = api.get("managers", query: [
                "season_id": sid,
                "select": "id,name,color,sort_order,roster_slots(slot,team_abbr)",
                "order": "sort_order.asc"
            ])
            async let recordRows: [TeamRecord] = api.get("team_records", query: [
                "season_id": sid, "select": "team_abbr,wins,losses,updated_at"
            ])
            async let snapshotRows: [SnapshotRow] = api.get("weekly_snapshots", query: [
                "season_id": sid, "select": "week,manager_id,rank", "order": "week.desc", "limit": "60"
            ])

            let (t, m, r, s) = try await (teamRows, managerRows, recordRows, snapshotRows)

            season = current
            teams = Dictionary(uniqueKeysWithValues: t.map { ($0.abbr, $0) })
            managers = m.map(Manager.init(row:))
            records = Dictionary(uniqueKeysWithValues: r.map { ($0.teamAbbr, $0) })

            let latest = s.map(\.week).max()
            previousRanks = Dictionary(uniqueKeysWithValues:
                s.filter { $0.week == latest }.map { ($0.managerId, $0.rank) })
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: Commissioner sign-in

    func signIn(email: String, password: String) async -> Bool {
        do {
            userId = try await api.signIn(email: email, password: password)
            isSignedIn = true
            await checkCommissioner()
            if !isCommissioner {
                api.signOut()
                isSignedIn = false
                errorMessage = "That account is not set up as a commissioner."
                return false
            }
            toast = "Signed in as commissioner."
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    func signOut() {
        api.signOut()
        isSignedIn = false
        isCommissioner = false
        userId = nil
    }

    private func checkCommissioner() async {
        guard let userId else { isCommissioner = false; return }
        do {
            let rows: [IdRowUser] = try await api.get("commissioners", query: ["select": "user_id"])
            isCommissioner = rows.contains { $0.userId == userId }
        } catch {
            isCommissioner = false
        }
    }

    // MARK: Commissioner actions

    func setLocked(_ locked: Bool) async {
        guard let season else { return }
        do {
            try await api.patch("seasons", query: ["id": "eq.\(season.id.uuidString)"],
                                body: ["rosters_locked": locked])
            toast = locked ? "Rosters locked." : "Rosters unlocked."
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func setTeam(manager: Manager, slot: Int, abbr: String?) async {
        guard let index = managers.firstIndex(where: { $0.id == manager.id }) else { return }
        let before = managers
        managers[index].teams[slot - 1] = abbr            // show the change right away
        let value: Any = abbr.map { $0 as Any } ?? NSNull()
        do {
            try await api.patch("roster_slots",
                                query: ["manager_id": "eq.\(manager.id.uuidString)", "slot": "eq.\(slot)"],
                                body: ["team_abbr": value])
        } catch {
            managers = before                              // put it back if the database said no
            errorMessage = error.localizedDescription
        }
    }

    func addManager(named name: String) async {
        guard let season else { return }
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { toast = "Enter a name first."; return }
        let color = Self.managerColors[managers.count % Self.managerColors.count]
        do {
            let data = try await api.post("managers", body: [
                "season_id": season.id.uuidString,
                "name": trimmed,
                "color": color,
                "sort_order": (managers.map(\.sortOrder).max() ?? -1) + 1
            ], returning: true)
            let created = try api.decode([IdRow].self, from: data)
            guard let id = created.first?.id else { return }
            let slots: [[String: Any]] = (1...5).map {
                ["manager_id": id.uuidString, "slot": $0, "team_abbr": NSNull()]
            }
            _ = try await api.post("roster_slots", body: slots)
            toast = "\(trimmed) added. Pick five teams."
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func startNewSeason(name: String, espnSeason: Int) async {
        do {
            _ = try await api.rpc("start_new_season", body: ["new_name": name, "new_espn_season": espnSeason])
            toast = "\(name) is live. Fill in the rosters."
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct IdRowUser: Decodable {
    let userId: UUID
}

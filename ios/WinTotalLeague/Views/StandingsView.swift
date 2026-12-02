import SwiftUI

struct StandingsView: View {
    @EnvironmentObject private var store: LeagueStore

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 10) {
                    header
                    ForEach(store.standings) { row in
                        NavigationLink(value: row.manager.id) {
                            StandingCard(row: row)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .navigationTitle("Standings")
            .navigationDestination(for: UUID.self) { id in
                ManagerDetailView(managerId: id)
            }
            .refreshable { await store.load() }
            .overlay {
                if store.managers.isEmpty && store.isLoading { ProgressView() }
            }
        }
    }

    private var header: some View {
        HStack {
            if let season = store.season {
                Text("\(season.name) season")
            }
            Spacer()
            if let updated = store.lastUpdated {
                Text("Updated \(updated.formatted(.relative(presentation: .named)))")
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .padding(.vertical, 2)
    }
}

struct StandingCard: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.colorScheme) private var scheme
    let row: StandingRow

    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Text(row.rankLabel)
                    .font(.display(22))
                    .foregroundStyle(.white)
                    .frame(minWidth: 46, minHeight: 38)
                    .padding(.horizontal, 6)
                    .background(row.manager.color, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                Text(row.manager.name)
                    .font(.display(26, weight: .bold))
                    .lineLimit(1)
                Spacer(minLength: 4)
                Text("\(row.total)")
                    .font(.display(38))
                    .monospacedDigit()
                DeltaView(delta: row.delta)
            }

            HStack(spacing: 6) {
                ForEach(Array(row.manager.teams.enumerated()), id: \.offset) { _, abbr in
                    TeamChip(abbr: abbr)
                }
            }
        }
        .padding(12)
        .background {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color(.secondarySystemBackground))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(row.manager.color.opacity(tintStrength(scheme))))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(row.manager.color.opacity(0.4), lineWidth: 1))
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(row.manager.name), rank \(row.rankLabel), \(row.total) wins")
    }
}

/// One of the five small team boxes on a standings card: abbreviation badge over the record.
private struct TeamChip: View {
    @EnvironmentObject private var store: LeagueStore
    let abbr: String?

    var body: some View {
        let team = abbr.flatMap { store.teams[$0] }
        let record = abbr.flatMap { store.records[$0] }
        VStack(spacing: 3) {
            TeamBadge(team: team, abbr: abbr ?? "", width: nil, height: 22, stripe: 3, fontSize: 11)
            Text(record.map { "\($0.wins)-\($0.losses)" } ?? "–")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .padding(.vertical, 5)
        .padding(.horizontal, 4)
        .frame(maxWidth: .infinity)
        .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}

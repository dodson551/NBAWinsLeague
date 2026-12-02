import SwiftUI

struct ManagerDetailView: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.colorScheme) private var scheme
    let managerId: UUID

    private var row: StandingRow? { store.standings.first { $0.manager.id == managerId } }

    var body: some View {
        ScrollView {
            if let row {
                VStack(spacing: 10) {
                    banner(row)
                    ForEach(Array(row.manager.teams.enumerated()), id: \.offset) { index, abbr in
                        TeamRow(index: index + 1, abbr: abbr, managerTotal: row.total)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
        }
        .navigationTitle(row?.manager.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.load() }
    }

    private func banner(_ row: StandingRow) -> some View {
        let lead = store.standings.first?.total ?? row.total
        let behind = lead - row.total
        return HStack(alignment: .bottom) {
            VStack(alignment: .leading, spacing: 6) {
                Text(row.manager.name).font(.display(40)).textCase(.uppercase)
                Text("Rank \(row.rankLabel) of \(store.standings.count)"
                     + (behind > 0 ? " · \(behind) behind the lead" : " · League leader"))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text("\(row.total)").font(.display(72)).monospacedDigit()
                Text("TOTAL WINS").font(.caption2.weight(.semibold)).tracking(1).foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .background {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(Color(.secondarySystemBackground))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(row.manager.color.opacity(tintStrength(scheme))))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .strokeBorder(row.manager.color.opacity(0.4), lineWidth: 1))
        }
    }
}

private struct TeamRow: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.colorScheme) private var scheme
    let index: Int
    let abbr: String?
    let managerTotal: Int

    var body: some View {
        let team = abbr.flatMap { store.teams[$0] }
        let record = abbr.flatMap { store.records[$0] }
        let share = managerTotal > 0 ? Double(record?.wins ?? 0) / Double(managerTotal) : 0
        let t = tintStrength(scheme)

        HStack(spacing: 12) {
            Text("\(index)")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .frame(width: 14)

            TeamBadge(team: team, abbr: abbr ?? "", stripe: 6)

            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(team?.name ?? "No team picked").font(.subheadline.weight(.semibold))
                    Spacer()
                    Text(record.map { "\($0.wins)-\($0.losses)" } ?? "0-0")
                        .font(.display(26)).monospacedDigit()
                }
                ProgressView(value: share).tint(team?.primary ?? .accentColor)
                Text("\(Int((share * 100).rounded()))% of total")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .background {
            let primary = team?.primary ?? .gray
            let secondary = team?.secondary ?? primary
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color(.secondarySystemBackground))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(
                    LinearGradient(colors: [primary.opacity(t), primary.opacity(t), secondary.opacity(t)],
                                   startPoint: .leading, endPoint: .trailing)))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(primary.opacity(0.4), lineWidth: 1))
        }
    }
}

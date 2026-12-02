import SwiftUI

struct RostersView: View {
    @EnvironmentObject private var store: LeagueStore

    @State private var confirmingUnlock = false
    @State private var showSignIn = false
    @State private var showNewSeason = false
    @State private var newManagerName = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    lockBar
                    ForEach(store.managers) { manager in
                        RosterCard(manager: manager, editable: store.isCommissioner && !store.rostersLocked)
                    }
                    if store.isCommissioner && !store.rostersLocked {
                        addManagerCard
                    }
                    if store.isCommissioner {
                        Button("Start a new season") { showNewSeason = true }
                            .buttonStyle(.bordered)
                            .padding(.top, 4)
                    }
                    accountRow
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .navigationTitle("Rosters")
            .refreshable { await store.load() }
            .sheet(isPresented: $showSignIn) { CommissionerSignInView() }
            .sheet(isPresented: $showNewSeason) { NewSeasonView() }
            .confirmationDialog("Unlock rosters for a new season?", isPresented: $confirmingUnlock,
                                titleVisibility: .visible) {
                Button("Unlock") { Task { await store.setLocked(false) } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Changes update the standings for everyone right away.")
            }
        }
    }

    // MARK: Lock bar

    @ViewBuilder private var lockBar: some View {
        HStack(spacing: 10) {
            Image(systemName: store.rostersLocked ? "lock.fill" : "lock.open.fill")
                .foregroundStyle(Color.accentColor)
            VStack(alignment: .leading, spacing: 2) {
                Text(store.rostersLocked ? "Rosters are locked." : "Rosters are unlocked.")
                    .font(.subheadline.weight(.semibold))
                if !store.isCommissioner && store.rostersLocked {
                    Text("Only the commissioner can change them.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer()
            if store.isCommissioner {
                if store.rostersLocked {
                    Button("Edit for new season") { confirmingUnlock = true }.buttonStyle(.bordered)
                } else {
                    Button("Lock rosters") { Task { await store.setLocked(true) } }.buttonStyle(.borderedProminent)
                }
            }
        }
        .padding(12)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    // MARK: Add manager

    private var addManagerCard: some View {
        HStack(alignment: .bottom, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                Text("NEW MANAGER").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                TextField("Name", text: $newManagerName)
                    .textFieldStyle(.roundedBorder)
                    .submitLabel(.done)
            }
            Button("Add") {
                let name = newManagerName
                newManagerName = ""
                Task { await store.addManager(named: name) }
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(14)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    // MARK: Account

    @ViewBuilder private var accountRow: some View {
        if store.isSignedIn {
            Button("Sign out", role: .destructive) { store.signOut() }
                .font(.footnote)
        } else {
            Button("Commissioner sign in") { showSignIn = true }
                .font(.footnote)
        }
    }
}

// MARK: - One manager's five slots

private struct RosterCard: View {
    @EnvironmentObject private var store: LeagueStore
    let manager: Manager
    let editable: Bool

    private let columns = [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Circle().fill(manager.color).frame(width: 14, height: 14)
                Text(manager.name).font(.display(24, weight: .bold))
                Spacer()
                Text("\(store.total(of: manager)) wins")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }

            LazyVGrid(columns: columns, spacing: 8) {
                ForEach(0..<5, id: \.self) { index in
                    SlotField(manager: manager, slot: index + 1, editable: editable)
                }
            }
        }
        .padding(14)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

private struct SlotField: View {
    @EnvironmentObject private var store: LeagueStore
    let manager: Manager
    let slot: Int
    let editable: Bool

    var body: some View {
        let abbr = manager.teams[slot - 1]
        let team = abbr.flatMap { store.teams[$0] }

        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                TeamDot(team: team)
                Text("TEAM \(slot)").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
            }
            if editable {
                Menu {
                    Picker("Team \(slot)", selection: Binding(
                        get: { abbr ?? "" },
                        set: { value in
                            Task { await store.setTeam(manager: manager, slot: slot, abbr: value.isEmpty ? nil : value) }
                        }
                    )) {
                        Text("Choose team").tag("")
                        ForEach(store.teamList) { Text("\($0.abbr) · \($0.name)").tag($0.abbr) }
                    }
                } label: {
                    field(text: label(abbr, team), showChevron: true)
                }
            } else {
                field(text: label(abbr, team), showChevron: false)
            }
        }
    }

    private func label(_ abbr: String?, _ team: Team?) -> String {
        guard let abbr, let team else { return "No team" }
        return "\(abbr) · \(team.name)"
    }

    private func field(text: String, showChevron: Bool) -> some View {
        HStack {
            Text(text).font(.subheadline).lineLimit(1).foregroundStyle(.primary)
            Spacer(minLength: 0)
            if showChevron {
                Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 10)
        .frame(minHeight: 44)
        .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Color(.separator), lineWidth: 1))
    }
}

// MARK: - Sheets

struct CommissionerSignInView: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var working = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                } footer: {
                    Text("For the league commissioner. Everyone else can see the standings without signing in.")
                }
            }
            .navigationTitle("Commissioner")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Sign in") {
                        working = true
                        Task {
                            let ok = await store.signIn(email: email, password: password)
                            working = false
                            if ok { dismiss() }
                        }
                    }
                    .disabled(email.isEmpty || password.isEmpty || working)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

struct NewSeasonView: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var endYear = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Season name, e.g. 2027-28", text: $name)
                    TextField("Ending year, e.g. 2028", text: $endYear)
                        .keyboardType(.numberPad)
                } footer: {
                    Text("Keeps the same managers, clears every roster, resets records to 0-0 and unlocks rosters so you can fill them in. The old season is kept.")
                }
            }
            .navigationTitle("New season")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Start") {
                        guard let year = Int(endYear) else { return }
                        Task {
                            await store.startNewSeason(name: name.trimmingCharacters(in: .whitespaces), espnSeason: year)
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || Int(endYear) == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

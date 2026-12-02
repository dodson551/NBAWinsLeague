import SwiftUI

@main
struct WinTotalLeagueApp: App {
    @StateObject private var store = LeagueStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .task { await store.start() }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var store: LeagueStore
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        TabView {
            StandingsView()
                .tabItem { Label("Standings", systemImage: "trophy") }
            RostersView()
                .tabItem { Label("Rosters", systemImage: "person.2") }
        }
        // Pick up fresh records whenever the app comes back to the front.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await store.load() } }
        }
        .alert("Something went wrong", isPresented: Binding(
            get: { store.errorMessage != nil },
            set: { if !$0 { store.errorMessage = nil } }
        )) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(store.errorMessage ?? "")
        }
        .overlay(alignment: .bottom) { ToastView() }
    }
}

struct ToastView: View {
    @EnvironmentObject private var store: LeagueStore

    var body: some View {
        if let text = store.toast {
            Text(text)
                .font(.footnote.weight(.semibold))
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(.thinMaterial, in: Capsule())
                .padding(.bottom, 70)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: text) {
                    try? await Task.sleep(nanoseconds: 2_600_000_000)
                    withAnimation { store.toast = nil }
                }
        }
    }
}

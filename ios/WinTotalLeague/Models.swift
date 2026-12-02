import Foundation
import SwiftUI

// MARK: - Rows as the database returns them (snake_case is converted by the decoder)

struct Season: Decodable, Identifiable, Equatable {
    let id: UUID
    let name: String
    let espnSeason: Int
    let isCurrent: Bool
    let rostersLocked: Bool
}

struct Team: Decodable, Identifiable, Hashable {
    let abbr: String
    let name: String
    let primaryColor: String
    let secondaryColor: String

    var id: String { abbr }
    var primary: Color { Color(hex: primaryColor) }
    var secondary: Color { Color(hex: secondaryColor) }
}

struct SlotRow: Decodable {
    let slot: Int
    let teamAbbr: String?
}

struct ManagerRow: Decodable {
    let id: UUID
    let name: String
    let color: String
    let sortOrder: Int
    let rosterSlots: [SlotRow]
}

struct TeamRecord: Decodable {
    let teamAbbr: String
    let wins: Int
    let losses: Int
    let updatedAt: String?
}

struct SnapshotRow: Decodable {
    let week: Int
    let managerId: UUID
    let rank: Int
}

struct IdRow: Decodable {
    let id: UUID
}

// MARK: - What the screens use

struct Manager: Identifiable, Equatable {
    let id: UUID
    var name: String
    var colorHex: String
    var sortOrder: Int
    /// Always five entries. nil means the slot is empty. A team can appear twice.
    var teams: [String?]

    var color: Color { Color(hex: colorHex) }

    init(row: ManagerRow) {
        id = row.id
        name = row.name
        colorHex = row.color
        sortOrder = row.sortOrder
        var slots = [String?](repeating: nil, count: 5)
        for s in row.rosterSlots where (1...5).contains(s.slot) {
            slots[s.slot - 1] = s.teamAbbr
        }
        teams = slots
    }
}

struct StandingRow: Identifiable {
    let manager: Manager
    let total: Int
    let rank: Int
    let tied: Bool
    /// Places moved since the last weekly snapshot. Positive is up. nil when there is no snapshot yet.
    let delta: Int?

    var id: UUID { manager.id }
    var rankLabel: String { (tied ? "T-" : "") + String(rank) }
}

// MARK: - Color from hex

extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet(charactersIn: "# ")).uppercased()
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        let r = Double((value >> 16) & 0xFF) / 255
        let g = Double((value >> 8) & 0xFF) / 255
        let b = Double(value & 0xFF) / 255
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1)
    }
}

import SwiftUI

/// How strongly a manager's or team's color tints a card: lighter in light mode.
func tintStrength(_ scheme: ColorScheme) -> Double { scheme == .dark ? 0.18 : 0.08 }

extension Font {
    /// The condensed italic look from the mockup.
    static func display(_ size: CGFloat, weight: Font.Weight = .heavy) -> Font {
        .system(size: size, weight: weight).italic().width(.condensed)
    }
}

/// A team abbreviation on its primary color, with the secondary color as a stripe along the bottom.
struct TeamBadge: View {
    let team: Team?
    var abbr: String
    var width: CGFloat? = 52          // nil fills the available width
    var height: CGFloat = 44
    var stripe: CGFloat = 5
    var fontSize: CGFloat = 14

    var body: some View {
        Text(abbr.isEmpty ? "—" : abbr)
            .font(.system(size: fontSize, weight: .bold))
            .tracking(0.5)
            .foregroundStyle(team == nil ? Color.secondary : Color.white)
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil)
            .background(team?.primary ?? Color(.tertiarySystemFill))
            .overlay(alignment: .bottom) {
                Rectangle().fill(team?.secondary ?? .clear).frame(height: stripe)
            }
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

/// The small primary-with-secondary-ring dot used beside roster slots.
struct TeamDot: View {
    let team: Team?

    var body: some View {
        Circle()
            .fill(team?.primary ?? Color(.tertiarySystemFill))
            .overlay(Circle().strokeBorder(team?.secondary ?? Color(.separator), lineWidth: 2))
            .frame(width: 14, height: 14)
    }
}

struct DeltaView: View {
    let delta: Int?

    var body: some View {
        Group {
            switch delta {
            case .none:
                Text("NEW").foregroundStyle(.secondary)
            case .some(let d) where d > 0:
                Label("+\(d)", systemImage: "arrowtriangle.up.fill")
                    .foregroundStyle(.green)
                    .accessibilityLabel("Up \(d)")
            case .some(let d) where d < 0:
                Label("\(d)", systemImage: "arrowtriangle.down.fill")
                    .foregroundStyle(.red)
                    .accessibilityLabel("Down \(-d)")
            default:
                Text("—").foregroundStyle(.secondary)
                    .accessibilityLabel("No change")
            }
        }
        .labelStyle(CompactLabelStyle())
        .font(.footnote.weight(.semibold))
        .monospacedDigit()
        .frame(minWidth: 40, alignment: .trailing)
    }
}

private struct CompactLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 3) {
            configuration.icon.font(.system(size: 9))
            configuration.title
        }
    }
}

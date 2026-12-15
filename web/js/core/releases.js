// Release notes shown in the "What's new" panel, newest first.
//
// When you release: bump `version` in config.js and add an entry here with the same version.
// Everyone who opens the app after the update sees the notes for every version they missed.
// Keep items short and written for the league, not for developers. Leave `items` empty
// (or skip the entry) for a release nobody needs to hear about.
export const RELEASES = [
  {
    version: "1.8",
    date: "Dec 2026",
    items: [
      ["Close finishes", "Get an alert when one of your teams is within 5 points with under 2 minutes left in the 4th or overtime. Switch it off under Me › Notifications."],
      ["What's new", "This panel. It shows up once after each update, and you can reopen it from the bottom of the Me tab."],
    ],
  },
  {
    version: "1.7",
    date: "Dec 2026",
    items: [
      ["Notifications", "Opt in on the Me tab for rank changes, your teams' tip-offs and final scores, and the Monday recap. On iPhone, open the app from your Home Screen first."],
      ["Weekly recap", "Tap the pill at the top of Standings to see who won the week, who moved, and the best and worst teams."],
      ["Race for 1st", "A chart of how many wins everyone trails the leader, on Standings and each manager page."],
      ["Works offline", "The app opens with the last standings it saw, and the header turns amber if standings stop updating."],
    ],
  },
  {
    version: "1.5.3",
    date: "Dec 2026",
    items: [["Easier-to-see team bars", "Teams with dark colors now use their secondary color on the progress bars in dark mode."]],
  },
  {
    version: "1.5.2",
    date: "Dec 2026",
    items: [["Where to watch", "Game cards show the TV channel before tip-off."]],
  },
];

// -1, 0 or 1, comparing dotted versions like "1.5.3" and "1.6".
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

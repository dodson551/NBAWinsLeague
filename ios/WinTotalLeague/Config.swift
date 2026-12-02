import Foundation

/// Connection details for the "NBA Wins League" Supabase project.
/// The anon key is meant to ship inside the app. Row level security in the
/// database is what keeps rosters safe, not hiding this key.
enum Config {
    static let supabaseURL = URL(string: "https://xchiirczbwdkyakwyqwo.supabase.co")!
    static let supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhjaGlpcmN6Yndka3lha3d5cXdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2NjA3OTIsImV4cCI6MjExMTIzNjc5Mn0.l8vppXJ5HJP4qGRR_GB6bErKgSjWHpV_uq-DDBgiPa8"
}

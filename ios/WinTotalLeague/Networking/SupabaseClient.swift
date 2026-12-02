import Foundation
import Security

struct APIError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

private struct AuthResponse: Decodable {
    struct User: Decodable { let id: UUID; let email: String? }
    let accessToken: String
    let refreshToken: String
    let user: User
}

/// A small client for Supabase's REST (PostgREST) and Auth endpoints.
/// No third-party packages needed.
@MainActor
final class SupabaseClient {
    static let shared = SupabaseClient()

    private(set) var accessToken: String?
    private let session = URLSession.shared
    private let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()

    private init() {}

    // MARK: Data

    func get<T: Decodable>(_ table: String, query: [String: String] = [:]) async throws -> [T] {
        let data = try await send("GET", path: "rest/v1/\(table)", query: query)
        return try decoder.decode([T].self, from: data)
    }

    func post(_ table: String, body: Any, returning: Bool = false) async throws -> Data {
        try await send("POST", path: "rest/v1/\(table)", body: body,
                       prefer: returning ? "return=representation" : "return=minimal")
    }

    func patch(_ table: String, query: [String: String], body: [String: Any]) async throws {
        _ = try await send("PATCH", path: "rest/v1/\(table)", query: query, body: body, prefer: "return=minimal")
    }

    func rpc(_ function: String, body: [String: Any]) async throws -> Data {
        try await send("POST", path: "rest/v1/rpc/\(function)", body: body)
    }

    func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        try decoder.decode(type, from: data)
    }

    // MARK: Auth

    /// Returns the signed-in user's id.
    func signIn(email: String, password: String) async throws -> UUID {
        let data = try await send("POST", path: "auth/v1/token", query: ["grant_type": "password"],
                                  body: ["email": email, "password": password], allowRefresh: false)
        let auth = try decoder.decode(AuthResponse.self, from: data)
        accessToken = auth.accessToken
        Keychain.save(auth.refreshToken, for: "refreshToken")
        return auth.user.id
    }

    /// Restores a session saved by an earlier sign-in. Returns the user id, or nil if there is none.
    func restoreSession() async -> UUID? {
        guard let token = Keychain.load("refreshToken") else { return nil }
        return try? await refresh(with: token)
    }

    func signOut() {
        accessToken = nil
        Keychain.delete("refreshToken")
    }

    private func refresh(with refreshToken: String) async throws -> UUID {
        let data = try await send("POST", path: "auth/v1/token", query: ["grant_type": "refresh_token"],
                                  body: ["refresh_token": refreshToken], allowRefresh: false)
        let auth = try decoder.decode(AuthResponse.self, from: data)
        accessToken = auth.accessToken
        Keychain.save(auth.refreshToken, for: "refreshToken")
        return auth.user.id
    }

    // MARK: Transport

    private func send(_ method: String, path: String, query: [String: String] = [:],
                      body: Any? = nil, prefer: String? = nil, allowRefresh: Bool = true) async throws -> Data {
        var components = URLComponents(url: Config.supabaseURL.appendingPathComponent(path),
                                       resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            components.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        request.setValue(Config.supabaseAnonKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(accessToken ?? Config.supabaseAnonKey)", forHTTPHeaderField: "Authorization")
        if let prefer { request.setValue(prefer, forHTTPHeaderField: "Prefer") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0

        // An expired sign-in: refresh once and retry.
        if status == 401, allowRefresh, let token = Keychain.load("refreshToken") {
            if (try? await refresh(with: token)) != nil {
                return try await send(method, path: path, query: query, body: body, prefer: prefer, allowRefresh: false)
            }
        }

        guard (200..<300).contains(status) else {
            throw APIError(message: Self.message(from: data, status: status))
        }
        return data
    }

    private static func message(from data: Data, status: Int) -> String {
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            for key in ["message", "msg", "error_description", "error"] {
                if let text = obj[key] as? String, !text.isEmpty { return text }
            }
        }
        return "Request failed (\(status))."
    }
}

// MARK: - Keychain (keeps the commissioner signed in)

enum Keychain {
    private static let service = "WinTotalLeague"

    static func save(_ value: String, for key: String) {
        delete(key)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    static func load(_ key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(_ key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(query as CFDictionary)
    }
}

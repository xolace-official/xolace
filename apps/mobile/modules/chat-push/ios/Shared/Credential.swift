import Foundation
import Security

/// What the app keeps for the push code to show Xolace (`src/features/chat/push/credential.ts`).
struct Kept: Decodable, Equatable {
  let credential: String
  /// The Clerk user it speaks for.
  let owner: String
  let url: String
}

protocol CredentialStore {
  func read() -> Kept?
  func delete()
}

extension CredentialStore {
  /// Whether the phone still has this person's credential: it goes as they sign out.
  func isStill(_ owner: String) -> Bool {
    read()?.owner == owner
  }

  /// Xolace no longer takes it. One that the app has put there since stays.
  func delete(refused: Kept) {
    if read()?.credential == refused.credential {
      delete()
    }
  }
}

/// Where `expo-secure-store` puts it (`release/chat-notification-service.test.ts`). It reads as nothing
/// before the phone is first unlocked after a restart.
struct Keychain: CredentialStore {
  let accessGroup: String

  private var place: [String: Any] {
    [
      kSecAttrAccessGroup as String: accessGroup,
      kSecAttrAccount as String: Data("xolace.chat-push".utf8),
      kSecAttrService as String: "xolace.chat-push:no-auth",
      kSecClass as String: kSecClassGenericPassword,
    ]
  }

  func read() -> Kept? {
    var query = place
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    query[kSecReturnData as String] = true
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess,
      let data = found as? Data
    else {
      return nil
    }
    return try? JSONDecoder().decode(Kept.self, from: data)
  }

  func delete() {
    SecItemDelete(place as CFDictionary)
  }
}

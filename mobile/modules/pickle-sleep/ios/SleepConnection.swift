import Foundation
import Security

// Keep the write-only, session-bound grant and cursor together. No HealthKit
// samples are written to disk. The grant never migrates through iCloud backup.
struct SleepConnection: Codable {
  let user: String
  let endpoint: URL
  let token: String
  let id: String
  var cursor: Data?
  var batch = 0

  private static var query: [String: Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrService as String: "com.pickleballs.sleep",
     kSecAttrAccount as String: "sync"]
  }

  static func read() -> SleepConnection? {
    var request = query
    request[kSecReturnData as String] = true
    var result: CFTypeRef?
    guard SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess,
          let data = result as? Data else { return nil }
    return try? JSONDecoder().decode(Self.self, from: data)
  }

  func save() -> Bool {
    guard let data = try? JSONEncoder().encode(self) else { return false }
    let attributes: [String: Any] = [
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    ]
    let status = SecItemUpdate(Self.query as CFDictionary, attributes as CFDictionary)
    if status == errSecItemNotFound {
      return SecItemAdd(Self.query.merging(attributes) { _, new in new } as CFDictionary, nil) == errSecSuccess
    }
    return status == errSecSuccess
  }

  static func clear() { SecItemDelete(query as CFDictionary) }
}

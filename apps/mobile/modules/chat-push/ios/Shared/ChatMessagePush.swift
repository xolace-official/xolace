import Foundation

/// What a chat message's push says of the message (`convex/chat/push.ts`), and nil for every other
/// notification. Expo carries `data` under `body`.
struct ChatMessagePush: Equatable {
  let conversationId: String
  let itemId: String
  let ordinal: Int?

  init?(userInfo: [AnyHashable: Any]) {
    guard let data = userInfo["body"] as? [String: Any],
      data["type"] as? String == "chat_message",
      let conversationId = data["conversationId"] as? String,
      let itemId = data["itemId"] as? String
    else {
      return nil
    }
    self.conversationId = conversationId
    self.itemId = itemId
    ordinal = data["ordinal"] as? Int
  }

  /// Whether someone who has read `other` has read this one too.
  func isRead(with other: ChatMessagePush) -> Bool {
    guard let ordinal, let last = other.ordinal else {
      return false
    }
    return conversationId == other.conversationId && ordinal <= last
  }
}

import UserNotifications

/// Each reply's notice, under the reply's own key, so a later one takes the place of the one before.
enum ReplyNotices {
  private static let prefix = "chat-reply-"
  private static var center: UNUserNotificationCenter { .current() }

  /// A tap opens the chat, as on a message's own (`src/lib/notification-tap.ts`).
  static func show(
    _ notice: ReplyNotice, in conversationId: String, for clientId: String, after seconds: TimeInterval? = nil
  ) async {
    let content = UNMutableNotificationContent()
    content.title = "Xolace"
    content.body = notice.rawValue
    content.threadIdentifier = conversationId
    content.userInfo = ["conversationId": conversationId, "type": "chat_message"]
    let trigger = seconds.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }
    try? await center.add(UNNotificationRequest(identifier: prefix + clientId, content: content, trigger: trigger))
  }

  static func clear(_ clientIds: [String]) {
    remove(clientIds.map { prefix + $0 })
  }

  static func clearAll() {
    center.getPendingNotificationRequests { remove($0.map(\.identifier).filter { $0.hasPrefix(prefix) }) }
    center.getDeliveredNotifications { remove($0.map(\.request.identifier).filter { $0.hasPrefix(prefix) }) }
  }

  private static func remove(_ identifiers: [String]) {
    center.removePendingNotificationRequests(withIdentifiers: identifiers)
    center.removeDeliveredNotifications(withIdentifiers: identifiers)
  }
}

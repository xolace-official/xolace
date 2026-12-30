import ExpoModulesCore
import ExpoNotifications
import UserNotifications

/// Puts the Reply button on chat messages, and answers it. Does nothing in a build without Chat v1:
/// only the config plugin (`plugins/with-chat-notification-service.js`) sets the key.
public class ChatPushAppDelegate: ExpoAppDelegateSubscriber {
  private var replies: ReplyDelegate?

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "XolaceChatPushGroup") as? String else {
      return true
    }
    // iOS keeps only a weak reference to a delegate. `shared` makes itself the delegate when it is
    // first used, so ours comes after it, and before iOS hands over the reply that started the app.
    let replies = ReplyDelegate(
      store: Keychain(accessGroup: group), shelf: .shared, others: NotificationCenterManager.shared)
    self.replies = replies
    let center = UNUserNotificationCenter.current()
    center.delegate = replies
    center.getNotificationCategories { there in
      center.setNotificationCategories(there.filter { $0.identifier != replyCategory.identifier }.union([replyCategory]))
    }
    return true
  }
}

let replyAction = "reply"

/// The push names it where the person can reply (`convex/chat/push.ts`). `authenticationRequired`:
/// whoever holds a locked phone can't write into someone's chat.
private let replyCategory = UNNotificationCategory(
  identifier: "chat_reply",
  actions: [
    UNTextInputNotificationAction(
      identifier: replyAction, title: "Reply", options: [.authenticationRequired],
      textInputButtonTitle: "Send", textInputPlaceholder: "Message")
  ],
  intentIdentifiers: [],
  options: []
)

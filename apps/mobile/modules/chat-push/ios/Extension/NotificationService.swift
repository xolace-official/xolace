import Intents
import UserNotifications

/**
 Shows what a chat message says in its notification (ADR 0020). The push itself never holds the
 words: this asks Xolace for them. Whatever goes wrong, the push's own words show, once. iOS shows
 them by itself if this process dies.

 It logs nothing.
 */
final class NotificationService: UNNotificationServiceExtension {
  private static let previewSeconds: TimeInterval = 10
  private static let pictureSeconds: TimeInterval = 5

  private let lock = NSLock()
  private let store: CredentialStore? = (Bundle.main.object(forInfoDictionaryKey: "XolaceAppGroup") as? String)
    .map(Keychain.init(accessGroup:))
  /// What the push itself says.
  private var plain = UNNotificationContent()
  /// What there is to show so far, and to whom.
  private var best: (content: UNNotificationContent, owner: String)?
  private var show: ((UNNotificationContent) -> Void)?
  private var work: Task<Void, Never>?

  override func didReceive(
    _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    guard let push = ChatMessagePush(userInfo: request.content.userInfo),
      let content = request.content.mutableCopy() as? UNMutableNotificationContent
    else {
      contentHandler(request.content)
      return
    }
    // The notifications of one chat gather in one stack.
    content.threadIdentifier = push.conversationId
    show = contentHandler
    plain = content.copy() as? UNNotificationContent ?? request.content
    work = Task {
      await fill(content, for: push)
      finish()
    }
  }

  /// Time is up: what there is by now.
  override func serviceExtensionTimeWillExpire() {
    work?.cancel()
    finish()
  }

  private func fill(_ content: UNMutableNotificationContent, for push: ChatMessagePush) async {
    guard let store else {
      return
    }
    let server = ChatServer()
    let preview = await previewOf(push, store: store) {
      await server.ask($0, $1, $2, timeout: Self.previewSeconds)
    }
    guard let preview else {
      return
    }
    content.categoryIdentifier = preview.canReply ? "chat_reply" : "chat_message"
    (content.title, content.body) = preview.words(insteadOf: content.body)
    guard let name = preview.senderName else {
      keep(content, for: preview.owner)
      return
    }
    keep(asMessage(content, from: name, in: push.conversationId, picture: nil), for: preview.owner)
    if let url = preview.picture, let picture = await senderPicture(at: url, timeout: Self.pictureSeconds) {
      keep(asMessage(content, from: name, in: push.conversationId, picture: picture), for: preview.owner)
    }
  }

  /**
   As a message from someone, with their picture. The intent is never donated
   (`INInteraction.donate`): that is what makes iOS suggest a person in the share sheet, Siri and
   Focus, where a name can give away that someone uses a support chat. Nor does it hold the words.
   */
  private func asMessage(
    _ content: UNMutableNotificationContent, from name: String, in conversationId: String, picture: Data?
  ) -> UNNotificationContent {
    let sender = INPerson(
      personHandle: INPersonHandle(value: conversationId, type: .unknown),
      nameComponents: nil,
      displayName: name,
      image: picture.map(INImage.init(imageData:)),
      contactIdentifier: nil,
      customIdentifier: conversationId
    )
    let intent = INSendMessageIntent(
      recipients: nil,
      outgoingMessageType: .outgoingMessageText,
      content: nil,
      speakableGroupName: nil,
      conversationIdentifier: conversationId,
      serviceName: nil,
      sender: sender,
      attachments: nil
    )
    return (try? content.updating(from: intent)) ?? content.copy() as? UNNotificationContent ?? content
  }

  private func keep(_ content: UNNotificationContent, for owner: String) {
    lock.lock()
    defer { lock.unlock() }
    best = (content.copy() as? UNNotificationContent ?? content, owner)
  }

  private func finish() {
    lock.lock()
    let (show, best) = (self.show, self.best)
    self.show = nil
    lock.unlock()
    show?(toShow(best, or: plain, store: store))
  }
}

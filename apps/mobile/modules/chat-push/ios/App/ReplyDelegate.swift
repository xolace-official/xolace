import UIKit
import UserNotifications

/**
 Answers Reply, and hands everything else to `expo-notifications` untouched. That one can't do it:
 it tells iOS that a reply is dealt with before any JavaScript has seen it, and iOS then stops the
 app.
 */
final class ReplyDelegate: NSObject, UNUserNotificationCenterDelegate {
  private let store: CredentialStore
  private let shelf: ReplyShelf
  private let others: UNUserNotificationCenterDelegate
  private let server = ChatServer()
  private let line = ReplyLine()

  init(store: CredentialStore, shelf: ReplyShelf, others: UNUserNotificationCenterDelegate) {
    self.store = store
    self.shelf = shelf
    self.others = others
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    guard response.actionIdentifier == replyAction,
      let text = (response as? UNTextInputNotificationResponse)?.userText,
      let push = ChatMessagePush(userInfo: response.notification.request.content.userInfo)
    else {
      others.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
      return
    }
    // iOS stops an app that calls this off the main thread.
    send(text, to: push) { DispatchQueue.main.async(execute: completionHandler) }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    others.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, openSettingsFor notification: UNNotification?) {
    others.userNotificationCenter?(center, openSettingsFor: notification)
  }

  private func send(_ text: String, to push: ChatMessagePush, done: @escaping () -> Void) {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      done()
      return
    }
    guard let owner = store.read()?.owner ?? shelf.owner else {
      // Nobody is signed in, so there is nobody to keep it for.
      Task {
        await ReplyNotices.show(.notSent, in: push.conversationId, for: UUID().uuidString)
        done()
      }
      return
    }
    let reply = WrittenReply(
      clientId: UUID().uuidString.lowercased(), conversationId: push.conversationId, itemId: push.itemId,
      owner: owner, text: text, writtenAt: (Date().timeIntervalSince1970 * 1000).rounded())
    shelf.start(reply)

    let ends = Date().addingTimeInterval(replySeconds)
    let (server, store, line) = (server, store, line)
    let sending = Task {
      await ReplyNotices.show(
        .unconfirmed, in: reply.conversationId, for: reply.clientId, after: unconfirmedAfterSeconds)
      let end = await line.next {
        await sendReply(
          reply, store: store,
          timeLeft: { Task.isCancelled ? 0 : ends.timeIntervalSinceNow },
          pause: { try? await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) }
        ) { path, body, kept in
          await server.ask(path, body, kept, timeout: askTimeout(ends.timeIntervalSinceNow))
        }
      }
      await finish(reply, push, end)
      done()
    }
    // Held until it is done. If iOS wants the time back, it stays on the shelf for the app.
    let app = UIApplication.shared
    var background = UIBackgroundTaskIdentifier.invalid
    background = app.beginBackgroundTask { sending.cancel() }
    Task { @MainActor in
      await sending.value
      app.endBackgroundTask(background)
    }
  }

  private func finish(_ reply: WrittenReply, _ push: ChatMessagePush, _ end: ReplyEnd) async {
    // First, or one that was sent could still be said to be unconfirmed.
    if shelf.isStill(reply.clientId) {
      switch noticeChange(after: end) {
      case .leave:
        break
      case .show(let notice):
        await ReplyNotices.show(notice, in: reply.conversationId, for: reply.clientId)
      case .takeBack:
        ReplyNotices.clear([reply.clientId])
      }
    }
    // Whoever wrote it may have signed out meanwhile: nothing about it is for the next person. Asked
    // once the notice is there: a sign-out before this may have missed it, and one after finds it.
    let isStill = shelf.isStill(reply.clientId)
    switch end {
    case .blocked, .sent:
      shelf.end(reply.clientId, isDone: true)
    case .refused, .unknown:
      shelf.end(reply.clientId, isDone: false)
    }
    guard isStill else {
      ReplyNotices.clear([reply.clientId])
      return
    }
    if case .sent(let badge, _) = end {
      await clear(readWith: push)
      if let badge {
        try? await UNUserNotificationCenter.current().setBadgeCount(badge)
      }
    }
    NotificationCenter.default.post(name: .chatReplyEnded, object: nil)
  }

  /// Replying marks the chat read up to the message it answers.
  private func clear(readWith push: ChatMessagePush) async {
    let center = UNUserNotificationCenter.current()
    let read = await center.deliveredNotifications().filter {
      ChatMessagePush(userInfo: $0.request.content.userInfo)?.isRead(with: push) ?? false
    }
    center.removeDeliveredNotifications(withIdentifiers: read.map(\.request.identifier))
  }
}

extension Notification.Name {
  static let chatReplyEnded = Notification.Name("XolaceChatReplyEnded")
}

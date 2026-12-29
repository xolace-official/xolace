import Foundation

/// What a notification may show of its message. What their Message previews leave out is nil here.
struct MessagePreview: Equatable {
  let canReply: Bool
  /// Whose chat it is.
  let owner: String
  let picture: URL?
  let senderName: String?
  let text: String?

  /// `body` is what the push says. It may be from before they chose to see no name, so without one
  /// here none of it stays (`convex/chat/pushWords.ts` has the same words).
  func words(insteadOf body: String) -> (title: String, body: String) {
    guard let senderName else {
      return ("Xolace", "You have a new message")
    }
    return (senderName, text ?? body)
  }
}

/// Nil: the push's own words stay (`convex/chat/pushRoutes.ts` has the contract).
func previewOf(_ push: ChatMessagePush, store: CredentialStore, ask: AskXolace) async -> MessagePreview? {
  guard let kept = store.read(),
    let answer = await ask("/chat/push/preview", ["itemId": push.itemId], kept)
  else {
    return nil
  }
  if answer.status == 401 {
    store.delete(refused: kept)
    return nil
  }
  guard answer.status == 200,
    answer.body["result"] as? String == "preview",
    answer.body["conversationId"] as? String == push.conversationId,
    // They may have signed out while we asked.
    store.isStill(kept.owner)
  else {
    return nil
  }
  let picture = (answer.body["avatarUrl"] as? String).flatMap(URL.init(string:))
  return MessagePreview(
    canReply: answer.body["canReply"] as? Bool ?? false,
    owner: kept.owner,
    picture: picture?.scheme == "https" ? picture : nil,
    senderName: words(answer.body["senderName"]),
    text: words(answer.body["text"])
  )
}

/// A notification is never empty.
private func words(_ value: Any?) -> String? {
  guard let text = value as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
    return nil
  }
  return text
}

/// What is shown in the end: they may have signed out while the picture was on its way.
func toShow<Content>(
  _ best: (content: Content, owner: String)?, or plain: Content, store: CredentialStore?
) -> Content {
  guard let best, store?.isStill(best.owner) == true else {
    return plain
  }
  return best.content
}

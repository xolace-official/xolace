import Foundation

/// How a reply written on a notification ended, as far as anyone knows.
enum ReplyEnd: Equatable {
  /// Xolace has it, and won't deliver it.
  case blocked
  /// It wasn't taken.
  case refused
  /// `badge`: the number for the app's icon now, where Xolace says it.
  case sent(badge: Int?, openChat: Bool)
  /// Xolace may have it. Never called unsent.
  case unknown
}

private enum Meaning {
  case blocked, checking, refused
  case sent(badge: Int?, openChat: Bool)
  /// None came, or not one of ours.
  case none
}

/// The route takes up to about 4 seconds to answer.
let replyAskSeconds: TimeInterval = 6
private let mostSecondsAnAsk: TimeInterval = 10
private let askAgainAfter: TimeInterval = 1

func askTimeout(_ timeLeft: TimeInterval) -> TimeInterval {
  min(mostSecondsAnAsk, max(replyAskSeconds, timeLeft))
}

/// Asks until it is decided, always under the reply's own key, which makes it one message however
/// often it is asked (`convex/chat/pushRoutes.ts` has the contract).
func sendReply(
  _ reply: WrittenReply, store: CredentialStore, timeLeft: () -> TimeInterval,
  pause: (TimeInterval) async -> Void, ask: AskXolace
) async -> ReplyEnd {
  var body = ["clientId": reply.clientId, "conversationId": reply.conversationId, "text": reply.text]
  body["itemId"] = reply.itemId
  var mayHaveIt = false
  while timeLeft() >= replyAskSeconds {
    guard let kept = store.read(), kept.owner == reply.owner else {
      return mayHaveIt ? .unknown : .refused
    }
    let answer = await ask("/chat/push/reply", body, kept)
    if answer?.status == 401 {
      store.delete(refused: kept)
    }
    switch meaning(of: answer) {
    case .blocked:
      return .blocked
    case .refused:
      return mayHaveIt ? .unknown : .refused
    case .sent(let badge, let openChat):
      return .sent(badge: badge, openChat: openChat)
    case .checking, .none:
      mayHaveIt = true
    }
    await pause(askAgainAfter)
  }
  return .unknown
}

/// Replies reach Xolace in the order they were written: each waits for the end of the one before.
actor ReplyLine {
  private var last: Task<Void, Never>?

  func next<End>(_ send: @escaping () async -> End) async -> End {
    let before = last
    let mine = Task {
      await before?.value
      return await send()
    }
    last = Task { _ = await mine.value }
    return await withTaskCancellationHandler {
      await mine.value
    } onCancel: {
      mine.cancel()
    }
  }
}

private func meaning(of answer: ServerAnswer?) -> Meaning {
  guard let answer else {
    return .none
  }
  switch answer.body["result"] as? String {
  case "checking":
    return .checking
  case "refused":
    guard let code = answer.body["code"] as? String else {
      return .none
    }
    return code == "blocked" ? .blocked : .refused
  case "sent":
    return .sent(
      badge: answer.body["badge"] as? Int,
      openChat: answer.body["openChat"] as? Bool ?? false
    )
  default:
    return .none
  }
}

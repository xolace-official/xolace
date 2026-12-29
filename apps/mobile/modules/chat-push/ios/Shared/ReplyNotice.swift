import Foundation

/// What a reply written on a notification may bring its writer, without a sound: one notice at most,
/// titled "Xolace".
enum ReplyNotice: String {
  case notSent = "Your message wasn't sent. Open the chat to see why."
  /// It never says why.
  case openChat = "There's something for you in your chat."
  case unconfirmed = "We couldn't confirm your message was sent. Open the chat to check."
}

/// How long a reply is asked about. iOS gives the app about 30 seconds.
let replySeconds: TimeInterval = 25

/**
 When `unconfirmed` shows. iOS is told to as the reply starts, and told not to once it is known how it
 ended. So it comes where the app was stopped halfway too, and never while the phone still asks.
 */
let unconfirmedAfterSeconds: TimeInterval = 30

enum NoticeChange: Equatable {
  /// `unconfirmed` comes when its time is up.
  case leave
  /// In place of `unconfirmed`.
  case show(ReplyNotice)
  case takeBack
}

func noticeChange(after end: ReplyEnd) -> NoticeChange {
  switch end {
  case .blocked, .refused:
    return .show(.notSent)
  case .sent(_, let openChat):
    return openChat ? .show(.openChat) : .takeBack
  case .unknown:
    return .leave
  }
}

package expo.modules.chatpush.rules

/** What a reply written on a notification may bring its writer, without a sound: one at most, titled "Xolace". */
enum class ReplyNotice(val words: String) {
  /** The phone was locked, and let it be written all the same. */
  LOCKED("Your message wasn't sent. Unlock your phone, then reply again."),
  NOT_SENT("Your message wasn't sent. Open the chat to see why."),

  /** It never says why. */
  OPEN_CHAT("There's something for you in your chat."),
  UNCONFIRMED("We couldn't confirm your message was sent. Open the chat to check.")
}

/** Null: there is nothing to say, and what was said before is taken back. */
fun noticeAfter(end: ReplyEnd): ReplyNotice? = when (end) {
  ReplyEnd.Blocked, ReplyEnd.Refused -> ReplyNotice.NOT_SENT
  is ReplyEnd.Sent -> if (end.openChat) ReplyNotice.OPEN_CHAT else null
  ReplyEnd.Unknown -> ReplyNotice.UNCONFIRMED
}

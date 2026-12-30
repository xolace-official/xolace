package expo.modules.chatpush.rules

import kotlin.math.max
import kotlin.math.min

/** How a reply written on a notification ended, as far as anyone knows. */
sealed interface ReplyEnd {
  /** Xolace has it, and won't deliver it. */
  data object Blocked : ReplyEnd

  /** It wasn't taken. */
  data object Refused : ReplyEnd
  data class Sent(val openChat: Boolean) : ReplyEnd

  /** Xolace may have it. Never called unsent. */
  data object Unknown : ReplyEnd
}

/** The route takes up to about 4 seconds to answer. */
const val REPLY_ASK_MS = 6_000L
private const val MOST_AN_ASK_MS = 10_000L
private const val ASK_AGAIN_AFTER_MS = 1_000L

fun askTimeout(timeLeftMs: Long): Long = min(MOST_AN_ASK_MS, max(REPLY_ASK_MS, timeLeftMs))

/**
 * Asks until it is decided, always under the reply's own key, which makes it one message however
 * often it is asked (`convex/chat/pushRoutes.ts` has the contract). [mayHaveIt]: Xolace may have been
 * asked before, by a run of the app that was stopped.
 */
fun sendReply(
  reply: WrittenReply,
  store: CredentialStore,
  mayHaveIt: Boolean,
  timeLeftMs: () -> Long,
  pause: (Long) -> Unit,
  ask: AskXolace
): ReplyEnd {
  val body = mapOf(
    "clientId" to reply.clientId,
    "conversationId" to reply.conversationId,
    "itemId" to reply.itemId,
    "text" to reply.text
  )
  var had = mayHaveIt
  while (timeLeftMs() >= REPLY_ASK_MS) {
    val kept = store.read()
    if (kept?.owner != reply.owner) {
      return if (had) ReplyEnd.Unknown else ReplyEnd.Refused
    }
    val answer = ask("/chat/push/reply", body, kept)
    if (answer?.status == 401) {
      store.delete(refused = kept)
    }
    when (val meaning = meaningOf(answer)) {
      ReplyEnd.Refused -> return if (had) ReplyEnd.Unknown else ReplyEnd.Refused
      ReplyEnd.Unknown -> had = true
      else -> return meaning
    }
    pause(ASK_AGAIN_AFTER_MS)
  }
  return ReplyEnd.Unknown
}

/** `Unknown`: it is being checked, or no answer came that is one of ours. */
private fun meaningOf(answer: ServerAnswer?): ReplyEnd {
  val body = answer?.body ?: return ReplyEnd.Unknown
  return when (body.opt("result")) {
    "sent" -> ReplyEnd.Sent(openChat = body.opt("openChat") == true)
    "refused" -> when (body.opt("code")) {
      "blocked" -> ReplyEnd.Blocked
      is String -> ReplyEnd.Refused
      else -> ReplyEnd.Unknown
    }
    else -> ReplyEnd.Unknown
  }
}

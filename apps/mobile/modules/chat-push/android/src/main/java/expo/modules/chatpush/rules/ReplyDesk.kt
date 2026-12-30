package expo.modules.chatpush.rules

import java.util.UUID
import kotlin.math.min

/** The notifications this app shows now. */
interface Tray {
  /**
   * Under [key], so a later one takes the place of the one before. A tap opens the chat, or only Xolace
   * where nobody can say which.
   */
  fun show(notice: ReplyNotice, conversationId: String?, key: String)
  fun clearNotices(keys: List<String>)

  /** The message's own notification. */
  fun clear(push: ChatMessagePush)

  /** Those of every message that is read once [push] is. */
  fun clearReadWith(push: ChatMessagePush)
}

/** How long a reply is asked about, as on iOS. */
const val REPLY_MS = 25_000L

/**
 * How long after it was written the phone still sends a reply by itself. Android may stop the app and
 * run its job again much later: their words don't go out by then without them knowing. The app sends
 * it once they open it, where they see it.
 */
const val STILL_SENDS_MS = 120_000L

/**
 * Taken away sooner after a reply, a notification stays in an open tray until that closes, though the
 * system no longer lists it. On an Android 15 emulator 2 seconds was too soon, and 2.5 was not.
 */
const val SETTLES_MS = 4_000L

/** How often a reply that the phone can't open is tried, a second apart. */
private const val TRIES = 3

/** What becomes of a reply written on a notification, from the tap on Send to its end. */
class ReplyDesk(
  private val shelf: ReplyShelf,
  private val store: CredentialStore,
  private val tray: Tray,
  private val now: () -> Long,
  private val pause: (Long) -> Unit,
  private val ask: AskXolaceInTime,
  /** A reply has been sent, or given up on. */
  private val ended: () -> Unit
) {
  /**
   * Keeps it on the phone and has [send] called for it, also if the phone stops the app first
   * ([schedule]). False: it wasn't taken, and the notification it was written on stays to try again.
   */
  fun take(text: String, push: ChatMessagePush, isLocked: Boolean, schedule: (clientId: String) -> Unit): Boolean {
    if (text.isBlank()) {
      return false
    }
    val clientId = UUID.randomUUID().toString()
    if (isLocked) {
      // Whoever holds a locked phone can't write into someone's chat.
      tray.show(ReplyNotice.LOCKED, push.conversationId, push.itemId)
      return false
    }
    // They have unlocked it and written again.
    tryTo { tray.clearNotices(listOf(push.itemId)) }
    val wipesBefore = shelf.wipes
    val owner = store.read()?.owner ?: shelf.owner
    if (owner == null) {
      // Nobody is signed in, so there is nobody to keep it for.
      tray.show(ReplyNotice.NOT_SENT, push.conversationId, clientId)
      return true
    }
    val reply = WrittenReply(
      clientId = clientId,
      conversationId = push.conversationId,
      itemId = push.itemId,
      ordinal = push.ordinal,
      owner = owner,
      text = text,
      writtenAt = now()
    )
    if (!shelf.start(reply, wipesBefore)) {
      if (shelf.isStill(clientId)) {
        // If the phone stops the app now nobody is left to say it. `finish` puts the end in its place.
        tryTo { tray.show(ReplyNotice.UNCONFIRMED, reply.conversationId, clientId) }
      }
      // As in `finish`: they may have signed out meanwhile, also as it was shown.
      if (!shelf.isStill(clientId)) {
        tryTo { tray.clearNotices(listOf(clientId)) }
        return true
      }
    }
    try {
      schedule(clientId)
    } catch (_: Exception) {
      finish(reply, ReplyEnd.Refused)
    }
    return true
  }

  /** [isAgain]: it was started before, and the phone stopped the app. [isStopped]: it wants to now. */
  fun send(clientId: String, isAgain: Boolean, isStopped: () -> Boolean) {
    val reply = try {
      read(clientId) ?: return
    } catch (_: UnreadReply) {
      leaveUnread(clientId)
      return
    }
    val ends = min(now() + REPLY_MS, reply.writtenAt + STILL_SENDS_MS)
    val timeLeft = {
      // The clock was set back, so nobody can say how old it is.
      val isOdd = now() < reply.writtenAt
      if (isStopped() || isOdd) 0 else ends - now()
    }
    val end = try {
      sendReply(reply, store, mayHaveIt = isAgain, timeLeft, pause) { path, body, kept ->
        ask(path, body, kept, askTimeout(timeLeft()))
      }
    } catch (_: Exception) {
      ReplyEnd.Unknown
    }
    finish(reply, end)
  }

  /** The key store can fail for a moment. */
  private fun read(clientId: String): WrittenReply? {
    repeat(TRIES - 1) {
      try {
        return shelf.take(clientId)
      } catch (_: UnreadReply) {
        pause(1_000)
      }
    }
    return shelf.take(clientId)
  }

  /** It stays for the app, which may be able to open it later. */
  private fun leaveUnread(clientId: String) {
    tryTo { tray.show(ReplyNotice.UNCONFIRMED, null, clientId) }
    // As in `finish`: they may have signed out as it was shown.
    if (!shelf.isThere(clientId)) {
      tryTo { tray.clearNotices(listOf(clientId)) }
      return
    }
    tryTo(ended)
  }

  private fun finish(reply: WrittenReply, end: ReplyEnd) {
    val clientId = reply.clientId
    // First, or one that was sent could still be said to be unconfirmed.
    if (shelf.isStill(clientId)) {
      val notice = noticeAfter(end)
      tryTo {
        if (notice == null) {
          tray.clearNotices(listOf(clientId))
        } else {
          tray.show(notice, reply.conversationId, clientId)
        }
      }
    }
    // Whoever wrote it may have signed out meanwhile: nothing about it is for the next person. Asked
    // once the notice is there: a sign-out before this may have missed it, and one after finds it.
    val isStill = shelf.isStill(clientId)
    shelf.end(clientId, isDone = end == ReplyEnd.Blocked || end is ReplyEnd.Sent)
    if (!isStill) {
      tryTo { tray.clearNotices(listOf(clientId)) }
      return
    }
    tryTo(ended)
    val since = now() - reply.writtenAt
    if (since in 0 until SETTLES_MS) {
      pause(SETTLES_MS - since)
    }
    tryTo {
      if (end is ReplyEnd.Sent) {
        // Replying marks the chat read up to the message it answers.
        tray.clearReadWith(reply.push)
      } else {
        tray.clear(reply.push)
      }
    }
  }

  /** What can't be shown or cleared stops neither this reply's end nor those that wait behind it. */
  private fun tryTo(step: () -> Unit) {
    try {
      step()
    } catch (_: Exception) {
      // It only shows less.
    }
  }
}

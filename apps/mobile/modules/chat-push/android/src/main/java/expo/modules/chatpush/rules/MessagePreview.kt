package expo.modules.chatpush.rules

/** What a notification may show of its message. What their Message previews leave out is null here. */
data class MessagePreview(
  val canReply: Boolean,
  /** Whose chat it is. */
  val owner: String,
  val picture: String?,
  val senderName: String?,
  val text: String?
) {
  val shown: Shown<Nothing>
    get() = if (senderName == null) {
      PLAIN.copy(canReply = canReply)
    } else {
      Shown(title = senderName, body = text ?: "Sent you a message", isFromSomeone = true, canReply = canReply)
    }
}

/** The words of a notification. `convex/chat/pushWords.ts` has the same ones for other phones. */
data class Shown<out Picture>(
  val title: String,
  val body: String,
  val isFromSomeone: Boolean,
  val canReply: Boolean,
  val picture: Picture? = null
)

/**
 * What shows when nobody can say more: the push has no words, so no name either. Also what a locked
 * phone shows where it hides the rest.
 */
val PLAIN: Shown<Nothing> =
  Shown(title = "Xolace", body = "You have a new message", isFromSomeone = false, canReply = false)

/** Null: [PLAIN] stays (`convex/chat/pushRoutes.ts` has the contract). */
fun previewOf(push: ChatMessagePush, store: CredentialStore, ask: AskXolace): MessagePreview? {
  val kept = store.read() ?: return null
  val answer = ask("/chat/push/preview", mapOf("itemId" to push.itemId), kept) ?: return null
  if (answer.status == 401) {
    store.delete(refused = kept)
    return null
  }
  val body = answer.body
  if (
    answer.status != 200 ||
    body.opt("result") != "preview" ||
    body.opt("conversationId") != push.conversationId ||
    // They may have signed out while we asked.
    !store.isStill(kept.owner)
  ) {
    return null
  }
  return MessagePreview(
    canReply = body.opt("canReply") == true,
    owner = kept.owner,
    picture = (body.opt("avatarUrl") as? String)?.takeIf { it.startsWith("https://") },
    senderName = words(body.opt("senderName")),
    text = words(body.opt("text"))
  )
}

/** A notification is never empty. */
private fun words(value: Any?): String? = (value as? String)?.takeIf { it.isNotBlank() }

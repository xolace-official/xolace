package expo.modules.chatpush.rules

import org.json.JSONException
import org.json.JSONObject

const val CHAT_MESSAGE = "chat_message"

/** What a chat message's push says of the message (`convex/chat/push.ts`). */
data class ChatMessagePush(val conversationId: String, val itemId: String, val ordinal: Long?) {
  /** Whether someone who has read [other] has read this one too. */
  fun isReadWith(other: ChatMessagePush): Boolean =
    conversationId == other.conversationId &&
      ordinal != null && other.ordinal != null && ordinal <= other.ordinal

  /** As the push had it: `src/lib/notification-tap.ts` and `notification-suppression.ts` read it. */
  fun toJson(): JSONObject = JSONObject()
    .put("type", CHAT_MESSAGE)
    .put("conversationId", conversationId)
    .put("itemId", itemId)
    .putOpt("ordinal", ordinal)

  companion object {
    /**
     * One that leaves the showing to us, from what Google delivers: Expo carries `data` as text under
     * `body`. Null for every other push, and for one with words of its own, as older builds get.
     */
    fun from(delivered: Map<String, String>): ChatMessagePush? {
      if (!delivered["title"].isNullOrEmpty() || !delivered["message"].isNullOrEmpty()) {
        return null
      }
      return try {
        of(JSONObject(delivered["body"] ?: return null))
      } catch (_: JSONException) {
        null
      }
    }

    fun of(data: JSONObject?): ChatMessagePush? {
      if (data?.opt("type") != CHAT_MESSAGE) {
        return null
      }
      return ChatMessagePush(
        conversationId = data.opt("conversationId") as? String ?: return null,
        itemId = data.opt("itemId") as? String ?: return null,
        ordinal = (data.opt("ordinal") as? Number)?.toLong()
      )
    }
  }
}

package expo.modules.chatpush.rules

import org.json.JSONObject

/** The phone's key store, in memory. */
class FakeStore(@Volatile var kept: Kept?) : CredentialStore {
  override fun read() = kept
  override fun delete() {
    kept = null
  }
}

val mine = Kept(credential = "mine", owner = "me", url = "https://xolace.test")
val another = Kept(credential = "another", owner = "me", url = "https://xolace.test")
val theirs = Kept(credential = "theirs", owner = "them", url = "https://xolace.test")
val push = ChatMessagePush(conversationId = "river", itemId = "item", ordinal = 7)

fun answered(body: Map<String, Any?>, status: Int = 200) = ServerAnswer(status, JSONObject(body))
fun refused(code: String, status: Int = 200) = answered(mapOf("result" to "refused", "code" to code), status)

fun reply(key: String = "key", owner: String = "me", writtenAt: Long = 1) = WrittenReply(
  clientId = key, conversationId = "river", itemId = "item", ordinal = 7, owner = owner,
  text = "Words $key", writtenAt = writtenAt
)

/** Turns every byte round, and can't open anything once it has forgotten. */
class FakeSealer : Sealer {
  private var mask = 1
  var isBroken = false
  override fun seal(plain: ByteArray): ByteArray {
    check(!isBroken)
    return turn(plain)
  }
  /** How many times more it can't open anything. */
  var closedFor = 0
  override fun open(sealed: ByteArray): ByteArray {
    check(closedFor-- <= 0)
    return turn(sealed)
  }
  override fun forget() {
    mask += 1
  }
  private fun turn(bytes: ByteArray) = ByteArray(bytes.size) { (bytes[it].toInt() xor mask).toByte() }
}

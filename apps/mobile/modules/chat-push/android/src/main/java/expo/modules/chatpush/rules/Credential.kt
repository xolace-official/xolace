package expo.modules.chatpush.rules

import org.json.JSONException
import org.json.JSONObject

/**
 * What the app keeps for the push code to show Xolace (`src/features/chat/push/credential.ts`).
 * [owner] is the Clerk user it speaks for.
 */
data class Kept(val credential: String, val owner: String, val url: String) {
  /** Never in a log or a crash report by accident. */
  override fun toString() = "Kept"

  companion object {
    fun from(json: String): Kept? = try {
      val kept = JSONObject(json)
      Kept(kept.getString("credential"), kept.getString("owner"), kept.getString("url"))
    } catch (_: JSONException) {
      null
    }
  }
}

interface CredentialStore {
  fun read(): Kept?
  fun delete()

  /** Whether the phone still has this person's credential: it goes as they sign out. */
  fun isStill(owner: String): Boolean = read()?.owner == owner

  /** Xolace no longer takes it. One that the app has put there since stays. */
  fun delete(refused: Kept) {
    if (read()?.credential == refused.credential) {
      delete()
    }
  }
}

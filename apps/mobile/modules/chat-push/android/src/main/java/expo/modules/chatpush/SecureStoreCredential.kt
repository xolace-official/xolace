package expo.modules.chatpush

import android.content.Context
import android.util.Base64
import expo.modules.chatpush.rules.CredentialStore
import expo.modules.chatpush.rules.Kept
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

private const val PREFERENCES = "SecureStore"
private const val NAME = "xolace.chat-push-xolace.chat-push"
private const val KEY_ALIAS = "AES/GCM/NoPadding:xolace.chat-push:keystoreUnauthenticated"

/**
 * Where `expo-secure-store` puts it (`release/chat-notification-service.test.ts`). Android starts no
 * code of ours before the phone is first unlocked after a restart.
 */
internal class SecureStoreCredential(context: Context) : CredentialStore {
  private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  override fun read(): Kept? = try {
    preferences.getString(NAME, null)?.let { Kept.from(open(JSONObject(it))) }
  } catch (_: Exception) {
    null
  }

  override fun delete() {
    preferences.edit().remove(NAME).commit()
  }

  private fun open(sealed: JSONObject): String {
    val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    val nonce = GCMParameterSpec(sealed.getInt("tlen"), Base64.decode(sealed.getString("iv"), Base64.DEFAULT))
    cipher.init(Cipher.DECRYPT_MODE, keys.getKey(KEY_ALIAS, null), nonce)
    return String(cipher.doFinal(Base64.decode(sealed.getString("ct"), Base64.DEFAULT)))
  }
}

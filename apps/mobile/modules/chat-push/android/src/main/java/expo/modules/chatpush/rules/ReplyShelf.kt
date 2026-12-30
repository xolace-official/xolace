package expo.modules.chatpush.rules

import org.json.JSONObject
import java.io.File
import java.io.IOException

/** A reply written on a notification, in answer to [itemId]. */
data class WrittenReply(
  /** Made once for it, and the same wherever it is sent from. */
  val clientId: String,
  val conversationId: String,
  val itemId: String,
  val ordinal: Long?,
  /** The Clerk user who wrote it. */
  val owner: String,
  val text: String,
  /** In milliseconds, by the phone's clock. */
  val writtenAt: Long
) {
  val push get() = ChatMessagePush(conversationId, itemId, ordinal)

  /** Never in a log or a crash report by accident. */
  override fun toString() = "WrittenReply"
}

/** It is on disk, and the phone can't open it now. */
class UnreadReply : Exception()

/** Makes what is on disk unreadable without this phone's key store. */
interface Sealer {
  fun seal(plain: ByteArray): ByteArray
  fun open(sealed: ByteArray): ByteArray

  /** Nothing sealed so far can be opened after this. */
  fun forget()
}

/**
 * Replies that Xolace isn't known to have, until the app's outbox takes them over. Each is on disk
 * before it is sent, so one the phone kills halfway isn't lost. They are someone's private words: a
 * sealed file each, in a folder that no backup takes, and gone with their chats
 * (`resetChatLocalData`). One that couldn't be written, on a full phone, is kept while the app runs.
 */
class ReplyShelf(private val folder: File, private val sealer: Sealer) {
  private class Row(val reply: WrittenReply, val hasEnded: Boolean)

  /**
   * Waiting to be sent, or being sent, by this run of the app: also where the key store can't open its
   * file again. Null once the app has it, so that it isn't written down again.
   */
  private val going = mutableMapOf<String, WrittenReply?>()
  private val unwritten = mutableMapOf<String, Row>()

  /** How often everything was deleted. */
  @get:Synchronized
  var wipes = 0
    private set

  /** Whose chats this phone has, as the app last said. */
  val owner: String?
    @Synchronized get() = read(ownerFile)

  /**
   * False: it isn't on disk, so it is lost if the phone stops the app now. It isn't kept at all where
   * its writer has signed out since there were [wipesBefore] ([isStill]).
   */
  @Synchronized
  fun start(reply: WrittenReply, wipesBefore: Int = wipes): Boolean {
    if (wipes != wipesBefore) {
      return false
    }
    going[reply.clientId] = reply
    return put(Row(reply, hasEnded = false))
  }

  /**
   * To send it. Null once the app has it, it was tried to the end, or its writer left the phone.
   * Throws [UnreadReply].
   */
  @Synchronized
  fun take(clientId: String): WrittenReply? {
    val row = rowOf(clientId)
    if (row == null && clientId !in going && isThere(clientId)) {
      throw UnreadReply()
    }
    val reply = going[clientId] ?: row?.takeUnless { it.hasEnded }?.reply ?: return null
    going[clientId] = reply
    return reply
  }

  /** [isDone]: Xolace has it, so the app needn't send it. */
  @Synchronized
  fun end(clientId: String, isDone: Boolean) {
    // Gone in a wipe: nothing of it is written again.
    if (clientId !in going) {
      return
    }
    val reply = going.remove(clientId)
    if (isDone) {
      delete(clientId)
    } else if (reply != null) {
      put(Row(reply, hasEnded = true))
    }
  }

  /** Whether it is on disk, readable or not. */
  @Synchronized
  fun isThere(clientId: String): Boolean = file(clientId)?.exists() == true

  /** False once whoever wrote it has left the phone. */
  @Synchronized
  fun isStill(clientId: String): Boolean = clientId in going

  /** Those for the app to send, now that these are [person]'s chats. Anyone else's are deleted. */
  @Synchronized
  fun leftBy(person: String): List<WrittenReply> {
    try {
      write(ownerFile, person)
    } catch (_: Exception) {
      // Asked only where there is no credential either.
    }
    val names = folder.list().orEmpty().filter { it.endsWith(ENDING) }.map { it.removeSuffix(ENDING) }
    val all = (names + unwritten.keys).distinct().mapNotNull { rowOf(it)?.reply }
    val (mine, others) = all.partition { it.owner == person }
    others.forEach { delete(it.clientId) }
    return mine.filter { it.clientId !in going }.sortedBy { it.writtenAt }
  }

  @Synchronized
  fun drop(clientIds: List<String>) = clientIds.forEach(::delete)

  @Synchronized
  fun wipe() {
    wipes += 1
    going.clear()
    unwritten.clear()
    folder.deleteRecursively()
    sealer.forget()
  }

  private val ownerFile get() = File(folder, "owner")

  /** Null for a key that isn't one: it could name a file elsewhere. */
  private fun file(clientId: String): File? =
    if (KEY.matches(clientId)) File(folder, clientId + ENDING) else null

  private fun rowOf(clientId: String): Row? =
    unwritten[clientId] ?: file(clientId)?.let(::read)?.let(::rowFrom)

  private fun put(row: Row): Boolean {
    val clientId = row.reply.clientId
    return try {
      write(file(clientId) ?: return false, jsonOf(row))
      unwritten -= clientId
      true
    } catch (_: Exception) {
      unwritten[clientId] = row
      false
    }
  }

  private fun delete(clientId: String) {
    if (clientId in going) {
      going[clientId] = null
    }
    unwritten -= clientId
    file(clientId)?.delete()
  }

  private fun read(file: File): String? = try {
    String(sealer.open(file.readBytes()))
  } catch (_: Exception) {
    null
  }

  /** Whole or not at all: the phone may stop the app halfway. */
  private fun write(file: File, text: String) {
    folder.mkdirs()
    val half = File(folder, "${file.name}.half")
    half.writeBytes(sealer.seal(text.toByteArray()))
    if (!half.renameTo(file)) {
      half.delete()
      throw IOException("A reply couldn't be put in its place")
    }
  }

  private companion object {
    const val ENDING = ".reply"
    val KEY = Regex("[A-Za-z0-9-]+")

    fun jsonOf(row: Row): String = with(row.reply) {
      JSONObject()
        .put("clientId", clientId)
        .put("conversationId", conversationId)
        .put("hasEnded", row.hasEnded)
        .put("itemId", itemId)
        .putOpt("ordinal", ordinal)
        .put("owner", owner)
        .put("text", text)
        .put("writtenAt", writtenAt)
        .toString()
    }

    fun rowFrom(text: String): Row? = try {
      val json = JSONObject(text)
      Row(
        WrittenReply(
          clientId = json.getString("clientId"),
          conversationId = json.getString("conversationId"),
          itemId = json.getString("itemId"),
          ordinal = (json.opt("ordinal") as? Number)?.toLong(),
          owner = json.getString("owner"),
          text = json.getString("text"),
          writtenAt = json.getLong("writtenAt")
        ),
        hasEnded = json.optBoolean("hasEnded")
      )
    } catch (_: org.json.JSONException) {
      null
    }
  }
}

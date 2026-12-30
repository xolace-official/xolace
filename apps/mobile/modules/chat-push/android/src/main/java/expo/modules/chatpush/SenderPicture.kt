package expo.modules.chatpush

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import expo.modules.chatpush.rules.fetch
import expo.modules.chatpush.rules.sampleSizeOf
import expo.modules.chatpush.rules.upTo
import java.net.URL
import kotlin.math.min

private const val MOST_BYTES = 10 * 1024 * 1024
private const val SIDE = 192

/** The picture at this address, round and small enough for a notification. Asked for without the credential, and kept nowhere. */
internal fun senderPicture(address: String, timeoutMs: Long): Bitmap? = try {
  val bytes = fetch(URL(address), timeoutMs) { connection ->
    if (connection.responseCode == 200) connection.inputStream.use { it.upTo(MOST_BYTES) } else null
  }
  bytes?.let(::read)?.let(::round)
} catch (_: Exception) {
  null
}

/** Read at about the size it shows at: a push has little memory. */
private fun read(bytes: ByteArray): Bitmap? {
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
  options.inSampleSize = sampleSizeOf(options.outWidth, options.outHeight, SIDE) ?: return null
  options.inJustDecodeBounds = false
  return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
}

private fun round(picture: Bitmap): Bitmap {
  val scale = SIDE.toFloat() / min(picture.width, picture.height)
  val middle = Matrix().apply {
    setScale(scale, scale)
    postTranslate((SIDE - picture.width * scale) / 2, (SIDE - picture.height * scale) / 2)
  }
  val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  paint.shader = BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(middle) }
  val round = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888)
  Canvas(round).drawCircle(SIDE / 2f, SIDE / 2f, SIDE / 2f, paint)
  return round
}

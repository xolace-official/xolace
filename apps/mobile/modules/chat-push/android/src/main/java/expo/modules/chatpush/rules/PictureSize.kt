package expo.modules.chatpush.rules

/** A picture shows as a circle: of one longer than this, for its width, hardly anything would. */
private const val MOST_STRETCHED = 4

/**
 * How many of its pixels to read as one, so that its shorter side is at least [side] and it takes little
 * memory. Null: it isn't a picture, or so long and thin that it would take a lot.
 */
fun sampleSizeOf(width: Int, height: Int, side: Int): Int? {
  val shorter = minOf(width, height)
  if (shorter <= 0 || maxOf(width, height) / shorter >= MOST_STRETCHED) {
    return null
  }
  return Integer.highestOneBit(maxOf(1, shorter / side))
}

/** A flag, a keycap, or an emoji with its skin tone, tag and joined parts. */
const PICTURE =
	"(?:\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}|\\p{Emoji}\\uFE0F|\\p{Emoji_Presentation})";
export const ONE_EMOJI = `(?:\\p{RI}{2}|[0-9#*]\\uFE0F?\\u20E3|${PICTURE}[\\u{E0020}-\\u{E007F}]*(?:\\u200D(?:${PICTURE}|\\p{Emoji}))*)`;

/** What a person sees as one: an emoji, or a letter with its marks. */
export const CHARACTER = `${ONE_EMOJI}|\\r\\n|[^\\p{M}\\u200D\\uFE0F][\\p{M}\\u200D\\uFE0F]*|[^]`;

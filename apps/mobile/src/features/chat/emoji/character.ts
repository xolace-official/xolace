/** A flag, a keycap, or an emoji with its skin tone, tag and joined parts. */
const PICTURE =
	"(?:\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}|\\p{Emoji}\\uFE0F|\\p{Emoji_Presentation})";
export const ONE_EMOJI = `(?:\\p{RI}{2}|[0-9#*]\\uFE0F?\\u20E3|${PICTURE}[\\u{E0020}-\\u{E007F}]*(?:\\u200D(?:${PICTURE}|\\p{Emoji}))*)`;

/** Drawn on the letter before it: an accent, a vowel sign, or a joiner. Burmese has some that aren't. */
const ON_IT =
	"(?:(?![\\u102B\\u102C\\u1038\\u1062-\\u1064\\u1067-\\u106D\\u1083\\u1087-\\u108C\\u108F\\u109A-\\u109C])[\\p{M}\\u0E33\\u0EB3\\u200C\\u200D\\uFF9E\\uFF9F])";
/** A Korean syllable, also when it is written in its parts. */
const SYLLABLE =
	"[\\u1100-\\u115F\\uA960-\\uA97C]*[\\u1160-\\u11A7\\uAC00-\\uD7A3\\uD7B0-\\uD7C6][\\u1160-\\u11A7\\uD7B0-\\uD7C6]*[\\u11A8-\\u11FF\\uD7CB-\\uD7FB]*|[\\u1100-\\u115F\\uA960-\\uA97C]+|[\\u11A8-\\u11FF\\uD7CB-\\uD7FB]+";
/** The consonants that Hindi and its neighbours write as one, and the sign that joins them. */
const CONSONANT =
	"[\\u0915-\\u0939\\u0958-\\u095F\\u0978-\\u097F\\u0995-\\u09B9\\u09DC-\\u09DF\\u09F0\\u09F1\\u0A95-\\u0AB9\\u0AF9\\u0B15-\\u0B39\\u0B5C-\\u0B5F\\u0B71\\u0C15-\\u0C39\\u0C58-\\u0C5A\\u0D15-\\u0D3A]";
const JOINS = "[\\u094D\\u09CD\\u0ACD\\u0B4D\\u0C4D\\u0D4D]";
const BETWEEN = "[\\u093C\\u09BC\\u0ABC\\u0B3C\\u0C3C\\u200D]*";
const CLUSTER = `${CONSONANT}(?:${BETWEEN}(?:${JOINS}${BETWEEN})+${CONSONANT})*`;

/** What a person sees as one, and SwiftUI counts as one: an emoji, or a letter with its marks. */
export const CHARACTER = `\\r\\n|[\\r\\n]|(?:${ONE_EMOJI}|${SYLLABLE}|${CLUSTER}|[^])${ON_IT}*`;

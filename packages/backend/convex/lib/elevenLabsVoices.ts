import { isVoiceSlug, type VoiceSlug } from "./shared";

export const VOICE_CATALOG = {
	ash: { elevenLabsId: "Bj9UqZbhQsanLzgalpEG", label: "Ash" },
	sage: { elevenLabsId: "RILOU7YmBhvwJGDGjNmP", label: "Sage" },
	vesper: { elevenLabsId: "BIvP0GN1cAtSRTxNHnWS", label: "Vesper" },
	wren: { elevenLabsId: "exsUS4vynmxd379XN4yO", label: "Wren" },
} as const satisfies Record<VoiceSlug, { elevenLabsId: string; label: string }>;

export const TONE_DEFAULT_VOICE: Record<string, string> = {
	adaptive: "c6SfcYrb2t09NHXiT80T",
	direct: "EkK5I93UQWFDigLMpZcX",
	gentle: "BpjGufoPiobT79j2vtj4",
	poetic: "Z3R5wn05IrDiVCyEkUrK",
	witnessed: "NOpBlnGInO9m6vDvFkFC",
};

export const VENT_DEFAULT_VOICE_ID = TONE_DEFAULT_VOICE.witnessed;

export function resolveVoiceId(
	slug: string | undefined,
	fallback: string
): string {
	return isVoiceSlug(slug) ? VOICE_CATALOG[slug].elevenLabsId : fallback;
}

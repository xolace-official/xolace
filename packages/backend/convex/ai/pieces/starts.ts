/**
 * Where a draft from nothing begins. With no description to build on, every
 * first draft asked the model for the same "calm, gently hopeful" music and
 * came back sounding alike; one of these, picked at random on the server,
 * gives the model a direction to make its own. Each is a scene or a sound,
 * never a person or a feeling label, and holds to `DRAFT_RULES`: calm or
 * warm, never bleak, no artist, song or label names. Some suit a voice,
 * but none names one: a description drafted alone is for an instrumental
 * (with Lyrics on, Draft for me drafts lyrics), and the song prompt adds
 * the voice itself. English, like the styles ElevenLabs takes; the draft
 * still follows the maker's language.
 *
 * Pure apart from `pickDraftStart`'s default `Math.random`. `drafting.ts`
 * picks one for each draft from nothing.
 */

export const DRAFT_STARTS = [
	"slow piano by a rain-streaked window",
	"fingerpicked acoustic guitar on a sunlit porch",
	"warm synth pads drifting in at dusk",
	"a warm cello and soft piano in a sunlit room",
	"brushed drums and upright bass, late evening",
	"warm nylon-string guitar and soft shakers, an easy sway",
	"ukulele and light hand claps on a bright morning",
	"harp and a distant flute beside a stream",
	"mellow electric piano over an easy beat, city lights",
	"bright acoustic strumming and a skipping beat, open fields",
	"kalimba and gentle rain, close and unhurried",
	"strummed guitar and soft drums on a long, open road",
] as const;

/** One of {@link DRAFT_STARTS}, at random; pass `random` to fix the pick in tests. */
export function pickDraftStart(random: () => number = Math.random): string {
	return (
		DRAFT_STARTS[Math.floor(random() * DRAFT_STARTS.length)] ?? DRAFT_STARTS[0]
	);
}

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

export function pickDraftStart(random: () => number = Math.random): string {
	return (
		DRAFT_STARTS[Math.floor(random() * DRAFT_STARTS.length)] ?? DRAFT_STARTS[0]
	);
}

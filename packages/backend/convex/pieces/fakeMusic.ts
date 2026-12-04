/**
 * The fake music provider (#997): a fixture MP3 and made-up metadata after
 * a short delay, so the app and E2E can make a piece without ElevenLabs.
 * `composePiece` reaches it only where `usesFakeMusic()` holds (./provider).
 */

import { FIXTURE_MP3_BASE64 } from "./fakeMusic.fixture";
import { composeBody, sectionsLyrics } from "./prompt";
import type { Composed, ComposeRequest } from "./provider";
import { PieceRefused } from "./refusal";

/** Long enough to see "Being made" on the card, short enough for E2E. */
const FAKE_DELAY_MS = 6000;
const MS_PER_S = 1000;
/** As many bars as `PEAK_COUNT` in ./provider. */
const FAKE_BARS = 60;
/** The card's waveform: a gentle swell, the shape of the fixture's chord. */
const FAKE_PEAKS = Array.from(
	{ length: FAKE_BARS },
	(_, i) => 0.3 + 0.25 * Math.sin(i / 4) ** 2 + 0.15 * Math.sin(i / 1.3) ** 2
);

/**
 * Words carrying this make the fake fail like an ElevenLabs error (#998),
 * so dev and E2E can see a failed card. Only the fake reads it.
 */
export const FAKE_FAIL_MARKER = "fake:fail";

/**
 * Words carrying this make the fake refuse them as ElevenLabs refuses names
 * (#999), with a suggestion, so dev and E2E can see a refused card.
 */
const FAKE_REFUSE_MARKER = "fake:refuse";
const FAKE_SUGGESTION =
	"Soft rain on a window, a slow piano and a warm, quiet hum";

/**
 * A song's words spread evenly over its length (#1000), so dev and E2E
 * have timings for the player's lyrics; none for an instrumental.
 */
function fakeTimings(lyrics: string | undefined, durationMs: number) {
	const words = lyrics?.split(/\s+/).filter(Boolean) ?? [];
	if (words.length === 0) {
		return;
	}
	const each = Math.floor(durationMs / words.length);
	return words.map((word, i) => ({
		endMs: (i + 1) * each,
		startMs: i * each,
		word,
	}));
}

export async function fakeCompose(req: ComposeRequest): Promise<Composed> {
	await new Promise((resolve) => setTimeout(resolve, FAKE_DELAY_MS));
	const words = `${req.description}\n${req.lyrics ?? ""}\n${JSON.stringify(req.sections ?? "")}`;
	if (words.includes(FAKE_FAIL_MARKER)) {
		throw new Error("[pieces] fake provider failed on request");
	}
	if (words.includes(FAKE_REFUSE_MARKER)) {
		throw new PieceRefused({ kind: "names", suggestion: FAKE_SUGGESTION });
	}
	const audio = Uint8Array.from(atob(FIXTURE_MP3_BASE64), (c) =>
		c.charCodeAt(0)
	);
	const durationMs = req.lengthS * MS_PER_S;
	// The plan ElevenLabs would compose, as detailed compose hands it back (#1001).
	const plan = req.sections ? composeBody(req).composition_plan : undefined;
	const lyrics = req.sections ? sectionsLyrics(req.sections) : req.lyrics;
	const sung = Boolean(lyrics?.trim());
	return {
		audio,
		c2pa: false,
		...(plan && { compositionPlan: JSON.stringify(plan) }),
		// It stands in for a piece as long as asked, so it costs its price;
		// the fixture itself is 10 s.
		durationMs,
		modelId: "fake",
		peaks: FAKE_PEAKS,
		songMetadata: {
			description: "A soft chord, made by the fake provider.",
			genres: ["ambient"],
			isExplicit: false,
			languages: [],
			title: sung ? "Fake Song" : "Fake Instrumental",
		},
		wordTimestamps: fakeTimings(lyrics, durationMs),
	};
}

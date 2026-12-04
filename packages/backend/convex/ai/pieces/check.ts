/**
 * The words check before a piece holds anything (#999, decided in #983):
 * moderation (called fresh, never the 48 h cache) and the classifier through
 * the safeguard, with no phrase floor, because lyrics may be fiction and a
 * sad song isn't a crisis. It reads only the maker's safety and the
 * safeguard's reject list. Names of artists, songs and labels are
 * ElevenLabs' to refuse. Nothing here stores or logs the words. Words the
 * safeguard rejects come back `content` even if they also read as a crisis:
 * the safeguard looks for rejection first, as it does for letters.
 */

import { checkWordsSafety } from "../intake/read";
import type { TalkPeak } from "../safeguard";

/**
 * `crisis`: no piece, the care sheet, an escalation. `content`: the
 * safeguard would reject these words. `unavailable`: moderation or the
 * classifier didn't answer, so nothing is held (fail closed). `pass`: on to
 * the hold.
 */
export type PieceWordsCheck =
	| { kind: "pass" }
	| { kind: "content" }
	| { kind: "unavailable" }
	| { kind: "crisis"; peak?: TalkPeak };

const NO_FLOOR = () => null;

/** Checks every part of a piece's words (the description, later lyrics) together. */
export async function checkPieceWords(
	parts: readonly string[]
): Promise<PieceWordsCheck> {
	const verdict = await checkWordsSafety(parts.join("\n\n"), NO_FLOOR);
	// A crisis either provider read stands, even with the other down: care first.
	if (verdict.level === "crisis") {
		return { kind: "crisis", ...(verdict.peak && { peak: verdict.peak }) };
	}
	if (verdict.rejected) {
		return { kind: "content" };
	}
	if (
		verdict.unavailable ||
		verdict.moderationUnavailable ||
		verdict.classifierUnavailable
	) {
		return { kind: "unavailable" };
	}
	return { kind: "pass" };
}

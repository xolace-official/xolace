import { checkWordsSafety } from "../intake/read";
import type { TalkPeak } from "../safeguard";

export type PieceWordsCheck =
	| { kind: "pass" }
	| { kind: "content" }
	| { kind: "unavailable" }
	| { kind: "crisis"; peak?: TalkPeak };

const NO_FLOOR = () => null;

export async function checkPieceWords(
	parts: readonly string[]
): Promise<PieceWordsCheck> {
	const verdict = await checkWordsSafety(parts.join("\n\n"), NO_FLOOR);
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

/**
 * ElevenLabs turning a piece's words away (#999), as a typed error the
 * making action tells apart from a failure: the hold goes back and the card
 * says why. Probed 2026-12-04, both come as a 400 with
 * `detail.status` `bad_prompt` (from the plan or a prompt compose) or
 * `bad_composition_plan` (a plan compose), and `detail.data.reason`;
 * names of artists, songs or labels read `copyrighted_material_detected`
 * and may carry `prompt_suggestion`, a rewrite of the whole prompt sent.
 */
import { type PieceAsk, suggestedDescription } from "./prompt";
import type { PieceRefusal } from "./validators";

const REFUSAL_STATUSES = new Set(["bad_prompt", "bad_composition_plan"]);
const NAMES_REASON = "copyrighted_material_detected";

export class PieceRefused extends Error {
	readonly refusal: PieceRefusal;

	constructor(refusal: PieceRefusal) {
		// The kind only: never the words or the suggestion.
		super(`[pieces] ElevenLabs refused the words: ${refusal.kind}`);
		this.name = "PieceRefused";
		this.refusal = refusal;
	}
}

const record = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: undefined;

/**
 * The refusal in an ElevenLabs error body, or null for any other error (a
 * bad key, an outage, a malformed request): those are failures. The reason
 * alone decides the kind: names read as `names`, anything else as
 * `harmful`, which the maker sees as a content refusal and never as a
 * crisis. A suggestion rides along with either, as a description of what
 * was asked for (`suggestedDescription`), or not at all when it isn't one.
 */
export function refusalOf(body: string, ask: PieceAsk): PieceRefusal | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return null;
	}
	const detail = record(record(parsed)?.detail);
	if (
		!(typeof detail?.status === "string" && REFUSAL_STATUSES.has(detail.status))
	) {
		return null;
	}
	const data = record(detail.data);
	const suggestion =
		typeof data?.prompt_suggestion === "string"
			? suggestedDescription(data.prompt_suggestion, ask)
			: undefined;
	const kind = data?.reason === NAMES_REASON ? "names" : "harmful";
	return suggestion ? { kind, suggestion } : { kind };
}

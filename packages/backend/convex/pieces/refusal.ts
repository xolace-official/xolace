/**
 * ElevenLabs refusals, probed 2026-12-04, come as a 400 with
 * `detail.status` `bad_prompt` (from the plan or a prompt compose) or
 * `bad_composition_plan` (a plan compose), and `detail.data.reason`;
 * names of artists, songs or labels read `copyrighted_material_detected`
 * and may carry `prompt_suggestion`, a rewrite of the whole prompt sent.
 * ElevenLabs documents no list of reasons, so only the ones seen to be about
 * the words refuse; the same statuses for any other reason are a failure.
 */
import { type PieceAsk, suggestedDescription } from "./prompt";
import type { PieceRefusal } from "./validators";

const REFUSAL_STATUSES = new Set(["bad_prompt", "bad_composition_plan"]);
const KIND_BY_REASON = new Map<string, PieceRefusal["kind"]>([
	["copyrighted_material_detected", "names"],
	["harmful_content", "harmful"],
]);
const REASON_LOG_CHARS = 80;

export class PieceRefused extends Error {
	readonly refusal: PieceRefusal;

	constructor(refusal: PieceRefusal) {
		super(`[pieces] ElevenLabs refused the words: ${refusal.kind}`);
		this.name = "PieceRefused";
		this.refusal = refusal;
	}
}

const record = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: undefined;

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
	const reason = typeof data?.reason === "string" ? data.reason : undefined;
	const kind = reason === undefined ? undefined : KIND_BY_REASON.get(reason);
	if (!kind) {
		throw new Error(
			`[pieces] ElevenLabs ${detail.status} for a reason not about the words: ${reason?.slice(0, REASON_LOG_CHARS) ?? "none"}`
		);
	}
	const suggestion =
		typeof data?.prompt_suggestion === "string"
			? suggestedDescription(data.prompt_suggestion, ask)
			: undefined;
	return suggestion ? { kind, suggestion } : { kind };
}

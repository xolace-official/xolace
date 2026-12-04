/**
 * The one prompt builder (#1000): what ElevenLabs is asked for, from
 * Xolace's fixed layers and the maker's words. The maker's words sit in one
 * layer only, the prompt: the description, then the lyrics exactly as
 * written. Xolace's layers are the framing around them and, on a plan, the
 * no-vocals style an instrumental needs. Nothing of the maker's is ever put
 * in a style list or copied into a plan's sections by us: ElevenLabs lays
 * the lyrics out when it plans. Pure, so it is tested on its own.
 */
import { fitPlan, type Plan } from "./plan";

/** Always sent: the API still defaults to `music_v1`, removed 2027-01-31. */
export const PIECE_MODEL_ID = "music_v2_5";

const MS_PER_S = 1000;

/** What the maker asked for: their words and the length chosen. */
export type PieceAsk = {
	description: string;
	/** Their lyrics, or none for an instrumental. */
	lyrics?: string;
	lengthS: number;
};

/** Xolace's fixed layers around the maker's words. */
const LAYERS = {
	instrumental: "Instrumental only, with no vocals.",
	lyrics: "Sung, with these lyrics exactly as written:",
} as const;

const sungLyrics = (ask: PieceAsk) => ask.lyrics?.trim() || undefined;

/** The prompt: the maker's description, then the vocal layer (and their lyrics). */
function piecePrompt(ask: PieceAsk) {
	const lyrics = sungLyrics(ask);
	return [
		ask.description.trim(),
		lyrics ? `${LAYERS.lyrics}\n${lyrics}` : LAYERS.instrumental,
	].join("\n\n");
}

/** The body for ElevenLabs' plan (free, rate limited). */
export function planBody(ask: PieceAsk) {
	return {
		model_id: PIECE_MODEL_ID,
		music_length_ms: ask.lengthS * MS_PER_S,
		prompt: piecePrompt(ask),
	};
}

type ComposeBody = {
	model_id: string;
	with_timestamps: boolean;
} & (
	| { composition_plan: Plan; prompt?: never; music_length_ms?: never }
	| {
			composition_plan?: never;
			prompt: string;
			music_length_ms: number;
			force_instrumental: boolean;
	  }
);

/**
 * The body for detailed compose: ElevenLabs' plan fitted to the length paid
 * for (an instrumental's words taken out), or, when there's no plan or it
 * can't be fitted, the prompt with the length. A plan goes alone: it can't
 * go with a prompt, a length or `force_instrumental`. A song asks for its
 * word timestamps.
 */
export function composeBody(ask: PieceAsk, plan?: unknown): ComposeBody {
	const sung = sungLyrics(ask) !== undefined;
	const lengthMs = ask.lengthS * MS_PER_S;
	const fitted =
		plan === undefined ? undefined : fitPlan(plan, lengthMs, !sung);
	const shared = { model_id: PIECE_MODEL_ID, with_timestamps: sung };
	if (fitted) {
		return { ...shared, composition_plan: fitted };
	}
	return {
		...shared,
		force_instrumental: !sung,
		music_length_ms: lengthMs,
		prompt: piecePrompt(ask),
	};
}

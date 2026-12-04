/**
 * Draft for me's model calls (#1000), for `pieces/draft.ts`. Each returns
 * the draft, or null on any failure (an error, an unreadable reply, the
 * deadline): the maker's words then stay as they were. Neither stores or
 * logs the words.
 */
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LYRICS_MAX_CHARS,
} from "../../lib/shared";
import { within } from "../intake/read";
import {
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../providers/anthropic";
import {
	buildDescriptionDraftPrompt,
	buildLyricsDraftPrompt,
	PIECE_DRAFT_MODEL,
	parseDraft,
} from "./draft";

/** Each try's limit; {@link DRAFT_DEADLINE_MS} bounds the call as a whole. */
const REQUEST_OPTIONS = { maxRetries: 1, timeout: 10_000 };

/** The maker is waiting on a spinner: past this, their words stay. */
const DRAFT_DEADLINE_MS = 15_000;

/** Room for a description, or 24 lines of lyrics, and the JSON around them. */
const DESCRIPTION_MAX_TOKENS = 300;
const LYRICS_MAX_TOKENS = 900;

async function draft(
	prompt: { system: string; user: string },
	maxTokens: number,
	maxChars: number
): Promise<string | null> {
	const abort = new AbortController();
	const call = getAnthropicClient()
		.messages.create(
			{
				max_tokens: maxTokens,
				messages: [{ content: prompt.user, role: "user" }],
				model: PIECE_DRAFT_MODEL,
				system: prompt.system,
				thinking: thinkingOff(PIECE_DRAFT_MODEL),
			},
			{ ...REQUEST_OPTIONS, signal: abort.signal }
		)
		.then((response) => parseDraft(extractTextFromResponse(response), maxChars))
		.catch((err: unknown) => {
			// The deadline's own abort has already logged.
			if (!abort.signal.aborted) {
				console.error("[pieces] draft failed", err);
			}
			return null;
		});
	return await within(
		call,
		DRAFT_DEADLINE_MS,
		() => {
			console.error("[pieces] draft past its deadline");
			return null;
		},
		abort
	);
}

/** A description of the music, from the maker's (or from nothing). */
export function draftDescription(ask: {
	description: string;
}): Promise<string | null> {
	return draft(
		buildDescriptionDraftPrompt(ask),
		DESCRIPTION_MAX_TOKENS,
		PIECE_DESCRIPTION_MAX_CHARS
	);
}

/** Lyrics for the music described, sized to its length, around the maker's lines. */
export function draftLyrics(ask: {
	description: string;
	lengthS: number;
	lyrics?: string;
}): Promise<string | null> {
	return draft(
		buildLyricsDraftPrompt(ask),
		LYRICS_MAX_TOKENS,
		PIECE_LYRICS_MAX_CHARS
	);
}

import { within } from "../../lib/deadline";
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LYRICS_MAX_CHARS,
} from "../../lib/shared";
import type { PieceSections } from "../../pieces/validators";
import {
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../providers/anthropic";
import {
	buildDescriptionDraftPrompt,
	buildKindlingDraftPrompt,
	buildLyricsDraftPrompt,
	buildLyricsWithDescriptionDraftPrompt,
	type KindlingAsk,
	PIECE_DRAFT_MODEL,
	parseDraft,
	parseLyricsWithDescription,
} from "./draft";
import { pickDraftStart } from "./starts";

export type { KindlingAsk } from "./draft";

import {
	buildSectionsDraftPrompt,
	parseSectionsDraft,
	type SectionsAsk,
} from "./sections";

const REQUEST_OPTIONS = { maxRetries: 1, timeout: 10_000 };

const DRAFT_DEADLINE_MS = 15_000;

const DESCRIPTION_MAX_TOKENS = 300;
const LYRICS_MAX_TOKENS = 900;
const LYRICS_WITH_DESCRIPTION_MAX_TOKENS =
	DESCRIPTION_MAX_TOKENS + LYRICS_MAX_TOKENS;
const SECTIONS_MAX_TOKENS = 1400;

async function draft<T>(
	prompt: { system: string; user: string },
	maxTokens: number,
	parse: (raw: string) => T | null
): Promise<T | null> {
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
		.then((response) => parse(extractTextFromResponse(response)))
		.catch((err: unknown) => {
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

export function draftDescription(ask: {
	description: string;
}): Promise<string | null> {
	return draft(
		buildDescriptionDraftPrompt({ ...ask, start: pickDraftStart() }),
		DESCRIPTION_MAX_TOKENS,
		(raw) => parseDraft(raw, PIECE_DESCRIPTION_MAX_CHARS)
	);
}

export function draftKindlingDescription(
	ask: KindlingAsk
): Promise<string | null> {
	return draft(buildKindlingDraftPrompt(ask), DESCRIPTION_MAX_TOKENS, (raw) =>
		parseDraft(raw, PIECE_DESCRIPTION_MAX_CHARS)
	);
}

export function draftLyrics(ask: {
	description: string;
	lengthS: number;
	lyrics?: string;
}): Promise<string | null> {
	return draft(buildLyricsDraftPrompt(ask), LYRICS_MAX_TOKENS, (raw) =>
		parseDraft(raw, PIECE_LYRICS_MAX_CHARS)
	);
}

export function draftLyricsWithDescription(ask: {
	lengthS: number;
	lyrics?: string;
}): Promise<{ description: string; lyrics: string } | null> {
	return draft(
		buildLyricsWithDescriptionDraftPrompt({ ...ask, start: pickDraftStart() }),
		LYRICS_WITH_DESCRIPTION_MAX_TOKENS,
		(raw) =>
			parseLyricsWithDescription(raw, {
				description: PIECE_DESCRIPTION_MAX_CHARS,
				lyrics: PIECE_LYRICS_MAX_CHARS,
			})
	);
}

export function draftSections(ask: SectionsAsk): Promise<PieceSections | null> {
	return draft(buildSectionsDraftPrompt(ask), SECTIONS_MAX_TOKENS, (raw) =>
		parseSectionsDraft(raw, ask.sung)
	);
}

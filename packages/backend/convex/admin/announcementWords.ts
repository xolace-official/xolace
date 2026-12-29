import { ConvexError, type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { textOf } from "../chat/core/timeline";
import { isLongerThan } from "../chat/limits";
import {
	ANNOUNCEMENT_LINKS_MAX,
	ANNOUNCEMENT_TITLE_MAX_CHARS,
	announcementLinkOf,
	CHAT_MESSAGE_MAX_CHARS,
	ERROR_CODES,
	hasVisibleText,
} from "../lib/shared";

/** What an announcement may say, the first time and in an edit. */

export const linkValidator = v.object({
	end: v.number(),
	start: v.number(),
	url: v.string(),
});
export type Link = Infer<typeof linkValidator>;

export const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

export const linksIn = ({ parts }: Pick<Doc<"chat_items">, "parts">): Link[] =>
	parts
		.flatMap(({ facets = [] }) => facets)
		.map(({ end, start, url = "" }) => ({ end, start, url }));

function requireWords({ text, title }: Words): void {
	if (!hasVisibleText(text)) {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in the text.");
	}
	if (title !== undefined && !hasVisibleText(title)) {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in the title.");
	}
	if (title && isLongerThan(ANNOUNCEMENT_TITLE_MAX_CHARS, title)) {
		throw refuse("title_too_long", "The title is too long.");
	}
	if (isLongerThan(CHAT_MESSAGE_MAX_CHARS, text)) {
		throw refuse(ERROR_CODES.chatTooLong, "The text is too long.");
	}
}

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** In the order they stand. Each is on whole characters that show, and only its own. */
function requireLinks(text: string, given: Link[]): Link[] {
	if (given.length > ANNOUNCEMENT_LINKS_MAX) {
		throw refuse(
			"link_refused",
			`An announcement can have ${ANNOUNCEMENT_LINKS_MAX} links at most.`
		);
	}
	const edges = new Set([text.length]);
	for (const { index } of given.length ? characters.segment(text) : []) {
		edges.add(index);
	}
	const links = given
		.map(({ end, start, url }) => ({ end, start, url }))
		.sort((a, b) => a.start - b.start);
	let last = 0;
	for (const { end, start, url } of links) {
		if (!announcementLinkOf(url)) {
			throw refuse(
				"link_refused",
				"A link can only go to an https or mailto address, or a screen in Xolace."
			);
		}
		const isOnWords =
			start >= last &&
			edges.has(start) &&
			edges.has(end) &&
			hasVisibleText(text.slice(start, end));
		if (!isOnWords) {
			throw refuse("link_refused", "A link isn't on words of its own.");
		}
		last = end;
	}
	return links;
}

interface Words {
	facets?: Link[];
	text: string;
	title?: string;
}

export const wordsArgs = {
	facets: v.optional(v.array(linkValidator)),
	text: v.string(),
	title: v.optional(v.string()),
};

/** These words as an announcement keeps them. Refuses what one may not say. */
export function requireAnnouncement({
	facets: given = [],
	text,
	title,
}: Words) {
	requireWords({ text, title });
	const facets = requireLinks(text, given).map((link) => ({
		...link,
		style: "link",
	}));
	return {
		parts: [{ text, type: "text" as const, ...(facets.length && { facets }) }],
		title,
	};
}

type Said = Pick<Doc<"chat_items">, "parts" | "title">;

export const isSame = (one: Said, other: Said): boolean =>
	textOf(one) === textOf(other) &&
	one.title === other.title &&
	JSON.stringify(linksIn(one)) === JSON.stringify(linksIn(other));

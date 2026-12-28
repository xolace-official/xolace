import {
	ANNOUNCEMENT_LINKS_MAX,
	ANNOUNCEMENT_TITLE_MAX_CHARS,
	announcementLinkOf,
	CHAT_MESSAGE_MAX_CHARS,
	hasVisibleText,
} from "@xolace/backend/shared";

/** What staff type. A link is `[words](address)` in the text. */
export interface Draft {
	text: string;
	title: string;
}

export interface Link {
	end: number;
	start: number;
	url: string;
}

/** What is published: the words alone, and where the links on them go. */
export interface Announcement {
	links: Link[];
	text: string;
	title: string;
}

/** The words and the address may each hold brackets of their own, one deep: `…/wiki/Camp_(film)`. */
const LINK =
	/\[(?!\])([^[\]]*(?:\[[^[\]]*\][^[\]]*)*)\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g;

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Characters as a person counts them, which is how the server counts. */
export function countOf(text: string): number {
	let count = 0;
	for (const _ of characters.segment(text)) {
		count += 1;
	}
	return count;
}

/** The space around it isn't published, nor a title that shows nothing. */
export function announcementOf(draft: Draft): Announcement {
	const typed = draft.text.trim();
	const links: Link[] = [];
	let text = "";
	let from = 0;
	for (const match of typed.matchAll(LINK)) {
		const [whole, words = "", url = ""] = match;
		text += typed.slice(from, match.index);
		links.push({ end: text.length + words.length, start: text.length, url });
		text += words;
		from = match.index + whole.length;
	}
	text += typed.slice(from);
	const title = draft.title.trim();
	return { links, text, title: hasVisibleText(title) ? title : "" };
}

const MAX = {
	text: CHAT_MESSAGE_MAX_CHARS,
	title: ANNOUNCEMENT_TITLE_MAX_CHARS,
};

export const counterOf = (of: keyof typeof MAX, words: string) =>
	`${countOf(words).toLocaleString("en")} of ${MAX[of].toLocaleString("en")}`;

export function tooLong(of: keyof typeof MAX, words: string): string | null {
	const over = countOf(words) - MAX[of];
	return over > 0
		? `This ${of} is too long. Take out ${over.toLocaleString("en")} character${over === 1 ? "" : "s"}.`
		: null;
}

/** What else is wrong with the text, once they try to publish it. */
export function problemIn({ links, text }: Announcement): string | null {
	if (!hasVisibleText(text)) {
		return "Write something to publish.";
	}
	if (links.length > ANNOUNCEMENT_LINKS_MAX) {
		return `An announcement can have ${ANNOUNCEMENT_LINKS_MAX} links at most.`;
	}
	// The server can't tell an address that no browser opens, such as one with a port too high.
	const refused = links.find(
		({ url }) => !(announcementLinkOf(url) && URL.canParse(url))
	);
	return refused
		? `"${refused.url}" can't be a link. Use an https:// or mailto: address, or a Xolace screen like xolace://letters.`
		: null;
}

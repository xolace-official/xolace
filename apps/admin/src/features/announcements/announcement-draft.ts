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

/** What to type for this announcement, its links written out again. */
export function draftOf({ links, text, title = "" }: Said): Draft {
	let typed = "";
	let from = 0;
	for (const { end, start, url } of links) {
		typed += `${text.slice(from, start)}[${text.slice(start, end)}](${url})`;
		from = end;
	}
	return { text: typed + text.slice(from), title };
}

/** An announcement as the server gives it. */
type Said = Omit<Announcement, "title"> & Partial<Pick<Announcement, "title">>;

export const isSame = (one: Said, other: Said): boolean =>
	one.text === other.text &&
	(one.title ?? "") === (other.title ?? "") &&
	one.links.length === other.links.length &&
	one.links.every(({ end, start, url }, index) => {
		const link = other.links[index];
		return link?.end === end && link.start === start && link.url === url;
	});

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
	const inside = links
		.map(({ end, start }) => text.slice(start, end))
		.find((words) => words.includes("]("));
	if (inside) {
		return `A link can't go inside another one. Take the brackets out of "${inside}".`;
	}
	// The server can't tell an address that no browser opens, such as one with a port too high.
	const refused = links.find(
		({ url }) => !(announcementLinkOf(url) && URL.canParse(url))
	);
	return refused
		? `"${refused.url}" can't be a link. Use an https:// or mailto: address, or a Xolace screen like xolace://letters.`
		: null;
}

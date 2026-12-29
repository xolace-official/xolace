import type { Id } from "@xolace/backend/dataModel";
import type { Page } from "../asking/ask-model";
import type { InboxRow, Thread, ThreadState } from "../chat-model";
import type { TimelineItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import type { UnsentMessage } from "../outbox/queue";
import type { Unsent } from "../outbox/unsent";
import type { Incoming } from "../requests/requests-model";
import type { Outgoing } from "../thread/outgoing";
import type { FromMe } from "../waiting/waiting-model";

const CONVERSATION = "conversation" as Id<"chat_conversations">;
const RIVER = { nameShown: "River" };

/** 24 December 2026, half past nine in the evening, wherever this runs. */
export const NOW = new Date(2026, 11, 24, 21, 30);

/** A time `daysAgo`, on the device's own clock. */
export const at = (daysAgo: number, hour: number, minute = 0) =>
	new Date(2026, 11, 24 - daysAgo, hour, minute).getTime();

const item = (
	place: number,
	fields: Pick<TimelineItem, "createdAt" | "fallbackText" | "mine" | "type"> &
		Partial<TimelineItem>
): TimelineItem => ({
	itemId: `item-${place}` as Id<"chat_items">,
	ordinal: fields.type === "card" ? undefined : place,
	parts: [],
	place,
	state: "released",
	...fields,
});

export const message = (
	place: number,
	mine: boolean,
	text: string,
	// Each a second after the one above it, as no two are written at once.
	createdAt = at(0, 21) + place * 1000
) =>
	item(place, {
		createdAt,
		fallbackText: text,
		mine,
		parts: [{ text, type: "text" }],
		type: "message",
	});

export const ACCEPTED = item(1, {
	createdAt: at(1, 20),
	event: { kind: "accepted" },
	fallbackText: "The request was accepted",
	mine: false,
	type: "event",
});

/** Newest first, as the server pages them. */
export const MESSAGES: TimelineItem[] = [
	message(3, false, "Now is good. What's on your mind tonight?"),
	message(2, true, "Hi River, is now okay?"),
	ACCEPTED,
];

/** A private card, beside the message it is about, as the server pages them. */
export const card = (
	beside: TimelineItem,
	shown: NonNullable<TimelineItem["card"]>,
	createdAt = beside.createdAt
): TimelineItem =>
	item(beside.place, {
		besideAt: beside.createdAt,
		card: shown,
		createdAt,
		fallbackText: "A card from Xolace",
		itemId: `card-${beside.place}` as Id<"chat_items">,
		mine: false,
		type: "card",
	});

/** What a seeker sees first in a chat with a Xolacer. */
export const TIPS = card(ACCEPTED, { kind: "safety_tips" });

/** As a seeker finds the chat once they are accepted. */
export const FIRST_VIEW: TimelineItem[] = [ACCEPTED, TIPS];

const event = (
	place: number,
	kind: NonNullable<TimelineItem["event"]>["kind"],
	mine: boolean,
	quiet?: boolean
) =>
	item(place, {
		createdAt: at(0, 21, 30) + place,
		event: { kind, quiet },
		fallbackText: `The chat: ${kind}`,
		mine,
		type: "event",
	});

/** A chat that rests, came back and rests again, with what was being checked at the time. */
export const RESTED: TimelineItem[] = [
	event(8, "rested", false),
	event(7, "picked_back_up", true),
	event(6, "rested", false, true),
	{
		...message(5, true, "One more thing before you go", at(0, 21, 22)),
		blocked: {
			reason: "resting",
			text: "The chat went to rest before this could be sent.",
		},
		ordinal: undefined,
		state: "blocked",
	},
	...MESSAGES,
];
export const ENDED: TimelineItem[] = [event(9, "ended", false), ...RESTED];
/** Ended before anybody wrote in it. */
export const ENDED_EMPTY: TimelineItem[] = [
	event(2, "ended", false),
	...FIRST_VIEW,
];
/** Ended by a block. */
export const BLOCKED: TimelineItem[] = [event(9, "ended", false), ...MESSAGES];

/** Asked again in a chat that had rested. */
export const ASKED_AGAIN: TimelineItem[] = [
	item(4, {
		createdAt: at(0, 21, 20),
		event: { kind: "asked_again" },
		fallbackText: "This chat is open again",
		mine: true,
		type: "event",
	}),
	...MESSAGES,
];

const HEAVY = message(4, true, "I don't think I can do tonight.", at(0, 21, 5));
const REPLY = message(5, false, "I'm here with you.", at(0, 21, 6));

/** What the seeker reads once the check hears a crisis in what they wrote. */
export const IN_CRISIS: TimelineItem[] = [
	REPLY,
	card(HEAVY, {
		kind: "crisis_resources",
		resources: [
			{
				description: "We're here - reach us any time",
				label: "Xolace Support",
				priority: 1,
				source: "xolace_support",
				type: "email",
				value: "support@example.com",
			},
			{
				label: "A helpline",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "000-000-000",
			},
			{
				label: "A text line",
				priority: 2,
				source: "text_support",
				type: "text",
				value: "Text HOME to 000000",
			},
			{
				description: "National emergency",
				label: "Emergency",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "000",
			},
		],
	}),
	HEAVY,
	...MESSAGES,
];

/** Where the server knows no lines for their country. */
export const IN_CRISIS_NO_LINES: TimelineItem[] = [
	card(HEAVY, { kind: "crisis_resources", resources: [] }),
	HEAVY,
	...MESSAGES,
];

/** Xolace's private cards come days later, beside something they sent. */
const REPORTED = MESSAGES[1] as TimelineItem;
export const WARNED: TimelineItem[] = [
	card(REPORTED, { canGoOn: true, kind: "warning" }, NOW.getTime()),
	...MESSAGES,
];
export const toldReporter = (
	outcome: "acted" | "reviewed" | "worry",
	canGoOn = true
): TimelineItem[] => [
	card(REPORTED, { canGoOn, kind: "report_outcome", outcome }, NOW.getTime()),
	...MESSAGES,
];

/** The same chat as its Xolacer reads it. */
export const FOR_XOLACER: TimelineItem[] = [
	REPLY,
	card(HEAVY, { kind: "xolacer_crisis_guide" }),
	HEAVY,
	...MESSAGES,
].map((each) =>
	each.type === "message" ? { ...each, mine: !each.mine } : each
);

/** Groups, both days, a long message and big emoji: enough to scroll. */
export const LONG_THREAD: TimelineItem[] = [
	message(14, false, "🙏", at(0, 21, 12)),
	message(13, false, "I'm glad you wrote it down.", at(0, 21, 11)),
	message(12, true, "❤️🎉", at(0, 21, 9)),
	message(11, true, "It helped more than I thought it would.", at(0, 21, 8)),
	message(10, true, "I tried the letter you mentioned.", at(0, 21, 8)),
	message(9, false, "How did today go?", at(0, 20, 55)),
	message(8, true, "Thank you. Talk tomorrow?", at(1, 22, 20)),
	message(
		7,
		false,
		"That sounds heavy to carry on your own. You don't have to sort all of it tonight. If you like, write one line about the part that keeps coming back, and leave the rest for when you've slept.",
		at(1, 22, 15)
	),
	message(6, true, "And then I go over it again in bed.", at(1, 22, 11)),
	message(5, true, "I keep replaying the call with my sister.", at(1, 22, 10)),
	message(4, false, "I'm here. Take your time.", at(1, 22, 6)),
	message(3, false, "Now is good. What's on your mind tonight?", at(1, 22, 5)),
	message(2, true, "Hi River, is now okay?", at(1, 22, 4)),
	ACCEPTED,
];

const refused = (
	place: number,
	text: string,
	reason: NonNullable<Outgoing["refusal"]>["reason"]
): Outgoing => ({
	clientId: `refused-${place}`,
	conversationId: CONVERSATION,
	item: {
		...message(place, true, text, at(0, 21, 20)),
		clientId: `refused-${place}`,
	},
	refusal: { reason },
});

const quoting = (of: TimelineItem, cut?: string): TimelineItem["quote"] => ({
	itemId: of.itemId,
	mine: of.mine,
	text: cut ?? of.fallbackText,
});
const replies = (
	place: number,
	mine: boolean,
	text: string,
	quote: TimelineItem["quote"]
): TimelineItem => ({
	...message(place, mine, text, at(0, 21, 20 + place)),
	quote,
});
const [LAST, , , , , , , LONG_ONE] = LONG_THREAD;

/** Replies to theirs and yours, to a long one, to emoji alone, to a link, and to one that is gone. */
export const REPLIES: TimelineItem[] = [
	replies(21, true, "🙏", LAST && quoting(LAST)),
	replies(20, false, "I meant to say something here.", null),
	replies(19, true, "Reading it now", {
		itemId: "elsewhere" as TimelineItem["itemId"],
		mine: false,
		text: "https://www.example.com/a/very/long/link/to/a/page/about/letters",
	}),
	replies(18, true, "This one stayed with me.", LONG_ONE && quoting(LONG_ONE)),
	replies(17, true, "You too?", LAST && quoting(LAST)),
	...LONG_THREAD,
];

const reacted = (
	to: TimelineItem,
	...reactions: NonNullable<TimelineItem["reactions"]>
): TimelineItem => ({ ...to, reactions });
const HEART = { emoji: "❤️", mine: false };

/** On each side, beside a quote, on a big emoji, in a group, and two people with the same one. */
export const REACTED: TimelineItem[] = [
	reacted(replies(23, true, "🙏", LAST && quoting(LAST)), HEART),
	reacted(message(22, false, "k"), HEART, { emoji: "❤️", mine: true }),
	reacted(message(21, false, "One more in the same group"), {
		emoji: "👍🏽",
		mine: true,
	}),
	...LONG_THREAD.map((it) =>
		it.type === "message" && it.place > 8 ? reacted(it, HEART) : it
	),
];

/** The first between two of `MESSAGES`, the others after them all. The last waited a day. */
export const NOT_SENT: Outgoing[] = [
	refused(2.5, "Sorry, one more thing.", "ended"),
	refused(3.5, "I wrote it all out, from the start of the week.", "too_long"),
	refused(4.5, "Are you around tomorrow?", "expired"),
];

/** One the check blocked, then one it hasn't decided on. */
export const CHECKED: TimelineItem[] = [
	{
		...message(5, true, "Could we carry on here instead?", at(0, 21, 21)),
		ordinal: undefined,
		state: "pending",
	},
	{
		...message(4, true, "You can find me at @quiet.river", at(0, 21, 20)),
		blocked: {
			reason: "contact_details",
			text: "Contact details can't be shared in chat, so everyone stays anonymous.",
		},
		ordinal: undefined,
		state: "blocked",
	},
	...MESSAGES,
];
/** A message, then an edit, that may share contact details and that the check gave no answer on. */
const UNCHECKED = {
	reason: "contact_unchecked",
	text: "We couldn't check this just now, and it may share contact details. Try again in a moment, or take them out.",
} as const;
export const COULDNT_CHECK: TimelineItem[] = [
	{
		...message(5, true, "I saw it on Instagram", at(0, 21, 21)),
		blocked: UNCHECKED,
		ordinal: undefined,
		state: "blocked",
	},
	{
		...message(4, true, "I saw it somewhere", at(0, 21, 20)),
		edit: {
			blocked: UNCHECKED,
			editId: "edit-unchecked" as NonNullable<TimelineItem["edit"]>["editId"],
			text: "I saw it on Instagram",
		},
	},
	...MESSAGES,
];
/** Written with no signal, while the chat came to rest. */
export const LEFT_RESTING: Outgoing[] = [
	refused(5.5, "Are you around tomorrow?", "resting"),
];
export const EDITED = "item-4" as Id<"chat_items">;
/** The blocked one in the field, with their own words behind it. */
export const EDITING: Draft = {
	editing: EDITED,
	edits: { [EDITED]: "You can find me here" },
	own: "I was going to say",
};

const anEdit = (n: number) =>
	`edit-${n}` as NonNullable<TimelineItem["edit"]>["editId"];

/** What becomes of messages the other person has: edits of them, and taking them back. */
export const EDITED_ONES: TimelineItem[] = [
	{
		...message(10, true, "I can't tonight", at(0, 21, 29)),
		edit: { editId: anEdit(1), text: "I can't tonight. Tomorrow?" },
	},
	{
		...message(9, true, "Find me after class", at(0, 21, 28)),
		edit: {
			blocked: {
				reason: "contact_details",
				text: "Contact details can't be shared in chat, so everyone stays anonymous.",
			},
			editId: anEdit(2),
			text: "Find me at @quiet.river",
		},
	},
	{
		...message(8, true, "See you at nine.", at(0, 21, 27)),
		edited: true,
		reactions: [HEART],
	},
	{
		...replies(7, false, "Nine works for me.", LAST && quoting(LAST)),
		createdAt: at(0, 21, 26),
		edited: true,
	},
	{ ...message(6, false, "🙏", at(0, 21, 25)), edited: true },
	{ ...message(5, true, ""), parts: [], removed: "deleted" },
	{ ...message(4, false, ""), parts: [], removed: "deleted" },
	...MESSAGES,
];

const gone = (
	place: number,
	mine: boolean,
	by: NonNullable<TimelineItem["removed"]>,
	minute: number
): TimelineItem => ({
	...message(place, mine, "", at(0, 21, minute)),
	parts: [],
	removed: by,
});

/** Deleted first, in the middle and last in a group, on both sides, near all it could be taken for. */
export const DELETED_ONES: TimelineItem[] = [
	{ ...replies(14, true, "Never mind, then.", null), createdAt: at(0, 21, 30) },
	gone(13, false, "hidden", 24),
	{
		...message(12, true, "Find me at @quiet.river", at(0, 21, 20)),
		blocked: {
			reason: "contact_details",
			text: "Contact details can't be shared in chat, so everyone stays anonymous.",
		},
		ordinal: undefined,
		state: "blocked",
	},
	gone(11, true, "deleted", 16),
	message(10, true, "I walked home the long way.", at(0, 21, 15)),
	gone(9, true, "deleted", 14),
	message(8, true, "It went better than I thought.", at(0, 21, 14)),
	message(7, false, "Take your time.", at(0, 21, 10)),
	gone(6, false, "deleted", 9),
	message(5, false, "How did the call go?", at(0, 21, 8)),
	gone(4, false, "deleted", 7),
	gone(3, true, "deleted", 1),
	message(2, true, "Hi River, is now okay?", at(0, 21, 1)),
	ACCEPTED,
];

/** Where each kind of link goes, and the words it is on. */
const LINKED =
	"Write to someone you miss. Read how we made it, or tell us what you think.";
const linkOn = (words: string, url: string) => {
	const start = LINKED.indexOf(words);
	return { end: start + words.length, start, style: "link", url };
};
/** As many kinds as a card shows, in the thousands, with mine among them. */
const MANY_COUNTS: NonNullable<TimelineItem["counts"]> = {
	others: 1045,
	shown: [..."👍🙏🌱🔥🎉🌊🌙💜😮"]
		.map((emoji, index) => ({
			count: Math.round(12_040 / (index * 3 + 1)),
			emoji,
			mine: false,
		}))
		.concat({ count: 1, emoji: "🫶🏾", mine: true }),
};
export const announcement = (
	place: number,
	text: string,
	fields: Partial<TimelineItem> = {},
	createdAt = at(0, 9) + place * 1000
): TimelineItem => ({ ...message(place, false, text, createdAt), ...fields });

/** Newest first: a long title and text, one with no title, and one with every kind of link. */
export const ANNOUNCEMENTS: TimelineItem[] = [
	announcement(
		3,
		Array.from(
			{ length: 12 },
			() =>
				"This one runs long, to see how a card holds more than a screen of words, line after line, with nothing cut."
		).join("\n\n"),
		{
			counts: MANY_COUNTS,
			title:
				"A title as long as one may be, which wraps over more than one line of its card",
		}
	),
	announcement(2, "Quiet hours are back tonight.", {
		counts: {
			others: 0,
			shown: [
				{ count: 310, emoji: "👍", mine: false },
				{ count: 12, emoji: "🌙", mine: true },
			],
		},
		edited: true,
	}),
	announcement(1, LINKED, {
		parts: [
			{
				facets: [
					linkOn("Write to someone you miss", "xolace://letters"),
					linkOn("how we made it", "https://example.com/letters"),
					linkOn("tell us", "mailto:hello@example.com"),
				],
				text: LINKED,
				type: "text",
			},
		],
		title: "Letters are here",
	}),
];

const HEADER = {
	conversationId: CONVERSATION,
	counterpart: RIVER,
	kind: "xolacer_chat" as const,
	revision: 3,
	status: "open" as const,
};

export const THREAD = {
	...HEADER,
	composer: { state: "can_send" as const },
	/** It began here. */
	historyBeforeFlip: undefined as boolean | undefined,
	role: "seeker" as const,
	/** Nothing read, or receipts off. */
	theirReadOrdinal: undefined as number | undefined,
};

export const INBOX = [
	{
		...HEADER,
		lastItem: MESSAGES[0] ?? null,
		lastItemAt: 3,
		lastItemRead: false,
		markedUnread: false,
		unread: 0,
	},
];

/** The Xolacer deleted their account: what they wrote is a tombstone, and the rest stays. */
export const PERSON_GONE = {
	...HEADER,
	composer: { state: "ended" as const },
	counterpart: { deleted: true, nameShown: "Deleted account" },
	status: "closed" as const,
};
export const PERSON_GONE_ITEMS: TimelineItem[] = [
	event(9, "ended", false),
	event(8, "rested", false),
	...MESSAGES.map((said) =>
		said.type === "message" && !said.mine
			? { ...said, parts: [], removed: "deleted" as const }
			: said
	),
];

/** What everyone reads and nobody answers. */
export const XOLACE_THREAD: Thread = {
	...THREAD,
	canReact: true,
	composer: {
		state: "read_only",
		text: "You can read here, but not write.",
	},
	conversationId: "announcements" as Id<"chat_conversations">,
	counterpart: null,
	kind: "announcements",
	role: "participant",
};
/** Its row in the inbox, with this as the last announced. */
export const xolaceRow = (
	lastItem: TimelineItem | undefined = ANNOUNCEMENTS[0],
	unread = 0
): InboxRow => ({
	conversationId: XOLACE_THREAD.conversationId,
	counterpart: null,
	kind: "announcements",
	lastItem: lastItem ?? null,
	lastItemAt: lastItem?.createdAt ?? 0,
	lastItemRead: false,
	markedUnread: false,
	readThrough:
		unread > 0 && lastItem
			? { itemId: lastItem.itemId, ordinal: lastItem.ordinal ?? 0 }
			: undefined,
	revision: 1,
	status: "open",
	unread,
});

/** Your own last message, read and not, and one who is typing (`TYPING`). */
export const ANSWERED_INBOX = [
	{ id: "read", lastItemRead: true, name: "River" },
	{ id: "sent", lastItemRead: false, name: "Wren" },
	{ id: "typing", lastItemRead: true, name: "Ash" },
].flatMap(({ id, lastItemRead, name }) =>
	INBOX.map((row) => ({
		...row,
		conversationId: id as Id<"chat_conversations">,
		counterpart: { nameShown: name },
		lastItem: message(4, true, "Talk tomorrow?"),
		lastItemRead,
	}))
);

export const TYPING: ReadonlySet<string> = new Set(["typing"]);

/** One with messages waiting, and one they marked unread themself. */
export const UNREAD_INBOX = INBOX.flatMap((row) => [
	{ ...row, unread: 3 },
	{
		...row,
		conversationId: "marked" as Id<"chat_conversations">,
		counterpart: { nameShown: "Wren" },
		markedUnread: true,
	},
]);

/** What only the phone has, with nothing in it. */
export const UNSENT_HERE: Unsent = {
	drafts: new Map(),
	outbox: new Map(),
	reads: new Map(),
};

/** One in the outbox. */
export const unsentMessage = (
	fields: Partial<UnsentMessage> = {}
): UnsentMessage => ({
	attempts: 0,
	clientId: "unsent",
	conversationId: CONVERSATION,
	kind: "xolacer_chat",
	place: 0,
	queuedOffline: false,
	text: "On my way",
	turn: 1,
	writtenAt: at(0, 21, 20),
	...fields,
});

const chatWith = (
	nameShown: string,
	ago: number,
	lastItem: TimelineItem,
	fields: Partial<InboxRow> = {}
): InboxRow => ({
	...HEADER,
	conversationId: nameShown as Id<"chat_conversations">,
	counterpart: { nameShown },
	lastItem: { ...lastItem, createdAt: at(ago, 20 - ago) },
	lastItemAt: at(ago, 20 - ago),
	lastItemRead: false,
	markedUnread: false,
	unread: 0,
	...fields,
});

const removed = (mine: boolean, by: "deleted" | "hidden") => ({
	...message(4, mine, ""),
	parts: [],
	removed: by,
});
const [PENDING, REFUSED] = CHECKED as [TimelineItem, TimelineItem];

/** One of each preview, newest first. */
export const PREVIEWS_INBOX: InboxRow[] = [
	chatWith("typing", 0, message(4, false, "Hi"), {
		counterpart: { nameShown: "Ash" },
	}),
	chatWith("Camper 7KQ2", 0, message(4, false, "Can we talk tonight?"), {
		unread: 2,
	}),
	chatWith("Draft", 0, message(4, false, "How did it go?")),
	chatWith("Outbox", 0, message(4, false, "I'm around until ten.")),
	chatWith("Pending", 0, PENDING),
	chatWith("Blocked", 0, REFUSED),
	chatWith("Read", 1, message(4, true, "Talk tomorrow?"), {
		lastItemRead: true,
	}),
	chatWith("Sent", 1, message(4, true, "Thank you.")),
	chatWith("Muted", 2, message(4, false, "No rush at all."), {
		mute: {},
		unread: 5,
	}),
	chatWith("They deleted", 3, removed(false, "deleted")),
	chatWith("You deleted", 4, removed(true, "deleted")),
	chatWith("Xolace removed", 5, removed(false, "hidden")),
	chatWith("Resting", 6, message(4, true, "Goodnight."), { status: "resting" }),
	chatWith("Ended", 9, ACCEPTED, { status: "closed" }),
];

/** What this phone has yet to send in two of those chats. */
export const UNSENT: Unsent = {
	...UNSENT_HERE,
	drafts: new Map([["Draft", { edits: {}, own: "Better than I" }]]),
	outbox: new Map([
		[
			"unsent",
			unsentMessage({
				conversationId: "Outbox" as Id<"chat_conversations">,
			}),
		],
	]),
};

const PEOPLE = ["River", "Wren", "Ash", "Zoë", "Juniper", "Sol", "Noor", "Ife"];

/** Enough to scroll. */
export const LONG_INBOX: InboxRow[] = Array.from({ length: 40 }, (_, n) =>
	chatWith(
		`${PEOPLE[n % PEOPLE.length]} ${n + 1}`,
		Math.floor(n / 4),
		message(4, n % 3 === 0, "Take your time. I'm here."),
		{ mute: n % 9 === 8 ? {} : undefined, unread: n % 6 === 5 ? n : 0 }
	)
);

const HOUR = 3_600_000;

/** To a Xolacer, the first to lapse first, as the server has them. */
export const REQUESTS = [
	{
		name: "Camper 7KQ2",
		origin: "suggestion",
		requestExpiresAt: NOW.getTime() + HOUR / 2,
		requestedAt: NOW.getTime() - 47.5 * HOUR,
		requestId: "first" as Id<"xolacer_conversations">,
		talkedBefore: false,
	},
	{
		name: "Camper M3XD",
		origin: "direct",
		requestExpiresAt: NOW.getTime() + 23 * HOUR,
		requestedAt: NOW.getTime() - 25 * HOUR,
		requestId: "second" as Id<"xolacer_conversations">,
		talkedBefore: true,
	},
] as const satisfies readonly Incoming[];

/** What a thread says over its oldest message. Any other row there is a day, or says who spoke. */
export function saidAbove(state: ThreadState): string | undefined {
	const [top] = state.phase === "ready" ? state.rows : [];
	return top?.kind === "note" ? top.text : undefined;
}

/** A Xolacer they haven't talked with. */
export const ASH = {
	ask: { state: "can" },
	available: true,
	bio: "I've been through grief, and I like to listen.",
	canRate: false,
	conversation: null,
	displayName: "Ash",
	isSelf: false,
	present: true,
	rating: 4.8,
	ratingCount: 12,
	specialties: ["grief", "anxiety"],
	xolacerProfileId: "ash" as Id<"emotional_profiles">,
	xolacerSince: at(300, 12),
} as unknown as Page;

/** Two they wait on, and what became of two others. */
export const FROM_ME = {
	answered: [
		{
			answer: "declined",
			canOpen: true,
			name: "Theo",
			requestId: "to-theo" as Id<"xolacer_conversations">,
			shown: false,
			xolacerProfileId: "theo" as Id<"emotional_profiles">,
		},
		{
			answer: "expired",
			canOpen: true,
			name: "Kai",
			requestId: "to-kai" as Id<"xolacer_conversations">,
			shown: false,
			xolacerProfileId: "kai" as Id<"emotional_profiles">,
		},
	],
	outgoing: [
		{
			name: "Amara",
			requestExpiresAt: NOW.getTime() + 47.5 * HOUR,
			requestedAt: NOW.getTime() - HOUR / 2,
			requestId: "to-amara" as Id<"xolacer_conversations">,
			xolacerProfileId: "amara" as Id<"emotional_profiles">,
		},
		{
			name: "Ash",
			requestExpiresAt: NOW.getTime() + HOUR / 5,
			requestedAt: NOW.getTime() - 47.8 * HOUR,
			requestId: "to-ash" as Id<"xolacer_conversations">,
			xolacerProfileId: "ash" as Id<"emotional_profiles">,
		},
	],
} satisfies FromMe;

/** Two they asked have deleted their accounts. */
export const FROM_ME_GONE = {
	answered: FROM_ME.answered.map((one) => ({
		...one,
		canOpen: false,
		deleted: true,
		name: "Deleted account",
	})),
	outgoing: [],
} satisfies FromMe;

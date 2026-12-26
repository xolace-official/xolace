import type { Id } from "@xolace/backend/dataModel";
import type { TimelineItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import type { Outgoing } from "../thread/outgoing";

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
export const EDITED = "item-4" as Id<"chat_items">;
/** The blocked one in the field, with their own words behind it. */
export const EDITING: Draft = {
	editing: EDITED,
	edits: { [EDITED]: "You can find me here" },
	own: "I was going to say",
};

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

import { itemText, type ServerItem, type TimelineItem } from "../item-text";
import type { EditRefusal } from "../thread/refusal";

type ItemId = TimelineItem["itemId"];
type EditId = NonNullable<TimelineItem["edit"]>["editId"];

/** A message of theirs to put in the field. */
export interface Editable {
	itemId: ItemId;
	/** What the message itself says, where `text` is a change to it that they don't have. */
	original?: string;
	text: string;
	/** What is sent changes it. One the check before delivery blocked is replaced instead. */
	theyHaveIt?: true;
}

/** An edit that has left the field. */
export interface SentEdit {
	/** The one the server had as this was sent, which they gave up for it. */
	over?: EditId;
	/** Why the server didn't take it. Absent while it is asked. */
	refusal?: EditRefusal;
	text: string;
}

/**
 * What someone is writing in a chat. The field holds one text at a time: their own words, or a
 * message they are editing, whose words are kept apart. So nothing has to tell from the
 * text which words are whose, and a send takes only what is on the screen.
 */
export interface Draft {
	/** The message in the field to edit. */
	editing?: ItemId;
	/** By message, as they have changed it so far. */
	edits: Readonly<Record<string, string>>;
	/** What each of those messages said as they started, so that one never changed isn't theirs. */
	from?: Readonly<Record<string, string>>;
	own: string;
	/** The message that their own words are a reply to. */
	replyTo?: ItemId;
	/** By message, those the server hasn't taken. Kept here so that no words are lost. */
	sentEdits?: Readonly<Record<string, SentEdit>>;
	/** The other person has the one in the field (`Editable`). */
	theyHaveIt?: true;
}

export const NO_DRAFT: Draft = { edits: {}, own: "" };

/** Whose words a text is: their own, or those of the message with this id. */
export type Whose = ItemId | typeof OWN;
export const OWN = "own";

export const inField = ({ editing, edits, own }: Draft) =>
	editing === undefined
		? ({ key: OWN, text: own } as const)
		: { key: editing, text: edits[editing] ?? "" };

/** What they made of each message they started to edit, where that is something else. */
const changedEdits = ({ edits, from }: Draft) =>
	Object.fromEntries(
		Object.entries(edits).filter(
			([id, text]) => text.trim() !== from?.[id]?.trim()
		)
	);

/**
 * All they were writing, once none of it can be sent: a draft can wait behind an edit, and an edit
 * behind the draft. Not those in `sentEdits`, which have their place under their messages.
 */
export const unsentWords = (draft: Draft) =>
	[draft.own, ...Object.values(changedEdits(draft))]
		.map((text) => text.trim())
		.filter(Boolean)
		.join("\n\n");

/** They have no more use for those. */
export const dropWords = ({ sentEdits }: Draft): Draft => ({
	...NO_DRAFT,
	...(sentEdits && { sentEdits }),
});

/** The field held `text`. It can say so late, of words that have made way, or left it for good. */
export function heard(draft: Draft, text: string, whose: Whose): Draft {
	if (whose === OWN) {
		return { ...draft, own: text };
	}
	return Object.hasOwn(draft.edits, whose)
		? { ...draft, edits: { ...draft.edits, [whose]: text } }
		: draft;
}

/** Edit was tapped. One emptied before, or never changed, starts from the message again. */
export const startEdit = (
	draft: Draft,
	{ itemId, original, text, theyHaveIt }: Editable
): Draft => ({
	...leaveEdit(draft),
	...(theyHaveIt ? { theyHaveIt } : {}),
	editing: itemId,
	edits: { ...draft.edits, [itemId]: changedEdits(draft)[itemId] || text },
	from: { ...draft.from, [itemId]: original ?? text },
});

/** Their own words have the field again. The edit's stay, for the next tap on its Edit. */
export const leaveEdit = ({
	editing: _,
	theyHaveIt: __,
	...draft
}: Draft): Draft => draft;

/** They chose a message to reply to, with their own words. */
export const startReply = (draft: Draft, itemId: ItemId): Draft => ({
	...leaveEdit(draft),
	replyTo: itemId,
});

/** The reply was sent, or given up. The words stay. */
export const dropReply = ({ replyTo: _, ...draft }: Draft): Draft => draft;

/** The edit was sent, or given up. Not one they have started again since. */
export function dropEdit(draft: Draft, itemId: ItemId): Draft {
	if (draft.editing === itemId) {
		return draft;
	}
	return withoutEdit(draft, itemId);
}

const without = <T>(id: string, all: Readonly<Record<string, T>> = {}) =>
	Object.fromEntries(Object.entries(all).filter(([one]) => one !== id));

const withoutEdit = (draft: Draft, id: ItemId): Draft => ({
	...draft,
	edits: without(id, draft.edits),
	from: without(id, draft.from),
});

/** An edit left the field for the server. It takes the place of the last one, sent or refused. */
export const sendEdit = (draft: Draft, id: ItemId, sent: SentEdit): Draft => ({
	...draft,
	sentEdits: { ...draft.sentEdits, [id]: sent },
});

/**
 * The server took `sent`. With a `refusal`, it didn't. A later one is still asked, the same words
 * again too, so it goes by which it is and not by what it says.
 */
export function editAnswered(
	draft: Draft,
	id: ItemId,
	sent: SentEdit,
	refusal?: EditRefusal
): Draft {
	if (draft.sentEdits?.[id] !== sent) {
		return draft;
	}
	return refusal
		? {
				...draft,
				sentEdits: { ...draft.sentEdits, [id]: { ...sent, refusal } },
			}
		: dropSentEdit(draft, id);
}

export const dropSentEdit = (draft: Draft, id: ItemId): Draft => ({
	...draft,
	sentEdits: without(id, draft.sentEdits),
});

/** The message is gone, so no edit of it is left to make. */
export const forgetMessage = (draft: Draft, id: ItemId): Draft =>
	withoutEdit(
		dropSentEdit(draft.editing === id ? leaveEdit(draft) : draft, id),
		id
	);

/** The app closed before the server had answered, so nothing says that it took these. */
export const unanswered = (draft: Draft): Draft =>
	draft.sentEdits
		? {
				...draft,
				sentEdits: Object.fromEntries(
					Object.entries(draft.sentEdits).map(([id, sent]) => [
						id,
						{ ...sent, refusal: sent.refusal ?? { reason: "other" as const } },
					])
				),
			}
		: draft;

/** Whether the server has these words for it, released or still being checked. */
export const hasEdit = (item: ServerItem, { text }: SentEdit) =>
	text === (item.edit?.text ?? itemText(item, ""));

/**
 * An edit they opened while it was still being sent, once they have it: the message says those
 * words itself now, so left alone they are nothing new.
 */
function released(draft: Draft, item: ServerItem): Draft {
	const { itemId, state } = item;
	const says = itemText(item, "");
	return state === "released" &&
		draft.edits[itemId]?.trim() === says.trim() &&
		draft.from?.[itemId] !== says
		? { ...draft, from: { ...draft.from, [itemId]: says } }
		: draft;
}

/** Without what these items, as the server has them now, leave nothing to do about. */
export function caughtUp(draft: Draft, items: ServerItem[]): Draft {
	let next = draft;
	for (const item of items) {
		const { itemId } = item;
		const sent = next.sentEdits?.[itemId];
		const edits = itemId === next.editing || Object.hasOwn(next.edits, itemId);
		if (item.removed && (sent || edits)) {
			next = forgetMessage(next, itemId);
		} else if (sent?.refusal && hasEdit(item, sent)) {
			next = released(dropSentEdit(next, itemId), item);
		} else {
			next = released(next, item);
		}
	}
	return next;
}

export const isEmpty = ({
	editing,
	edits,
	own,
	replyTo,
	sentEdits = {},
}: Draft) =>
	Object.keys(sentEdits).length === 0 &&
	own === "" &&
	editing === undefined &&
	replyTo === undefined &&
	Object.keys(edits).length === 0;

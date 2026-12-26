import type { TimelineItem } from "../item-text";

type ItemId = TimelineItem["itemId"];

/** A message the check before delivery blocked, to edit. */
export interface BlockedMessage {
	itemId: ItemId;
	text: string;
}

/**
 * What someone is writing in a chat. The field holds one text at a time: their own words, or a
 * blocked message they are editing, whose words are kept apart. So nothing has to tell from the
 * text which words are whose, and a send takes only what is on the screen.
 */
export interface Draft {
	/** The blocked message in the field, which the next one sent takes the place of. */
	editing?: ItemId;
	/** By message, as they have changed it so far. */
	edits: Readonly<Record<string, string>>;
	own: string;
}

export const NO_DRAFT: Draft = { edits: {}, own: "" };

/** Whose words a text is: their own, or those of the blocked message with this id. */
export type Whose = ItemId | typeof OWN;
export const OWN = "own";

export const inField = ({ editing, edits, own }: Draft) =>
	editing === undefined
		? ({ key: OWN, text: own } as const)
		: { key: editing, text: edits[editing] ?? "" };

/** The field held `text`. It can say so late, of words that have made way, or left it for good. */
export function heard(draft: Draft, text: string, whose: Whose): Draft {
	if (whose === OWN) {
		return { ...draft, own: text };
	}
	return Object.hasOwn(draft.edits, whose)
		? { ...draft, edits: { ...draft.edits, [whose]: text } }
		: draft;
}

/** Edit was tapped. One emptied before starts from the message again. */
export const startEdit = (
	draft: Draft,
	{ itemId, text }: BlockedMessage
): Draft => ({
	...draft,
	editing: itemId,
	edits: { ...draft.edits, [itemId]: draft.edits[itemId] || text },
});

/** The edit was sent or given up: their own words have the field again. */
export function endEdit({ editing, edits, own }: Draft): Draft {
	const { [editing ?? ""]: _, ...others } = edits;
	return { edits: others, own };
}

export const isEmpty = ({ editing, edits, own }: Draft) =>
	own === "" && editing === undefined && Object.keys(edits).length === 0;

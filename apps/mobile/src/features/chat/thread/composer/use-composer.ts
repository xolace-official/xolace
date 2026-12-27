import { hasVisibleText } from "@xolace/backend/shared";
import { type RefObject, useRef, useState } from "react";
import type { TimelineItem } from "../../item-text";
import {
	type BlockedMessage,
	dropEdit,
	dropReply,
	heard,
	inField,
	leaveEdit,
	startEdit,
	startReply,
	type Whose,
} from "../../outbox/drafts";
import type { ThreadScreenData } from "../thread-data";
import type { FieldHandle } from "./composer-row-props";

/** Longer than between the taps of a double tap. */
const SECOND_TAP_MS = 500;
/**
 * For the strip over the field to open, and the list to move up for it. With the keyboard rising
 * at the same time, `KeyboardChatScrollView` makes room for only one of them.
 */
const STRIP_MS = 100;

type Said = [text: string, whose: Whose];

/**
 * The text stays in the field, so typing re-renders nothing here but the moment Send turns on or
 * off, and a send asks the field for it. The phone keeps it as they type (`outbox/drafts.ts`). The
 * field is emptied as the message leaves, not once it has arrived: one the server refuses stays in
 * the timeline, and only a blocked one comes back, when its Edit is tapped.
 */
export function useComposer(
	// Not `actions` whole, which is new with each message: `change` would be too, and the glass
	// field can miss a key while its listener is put back.
	{
		actions: { changeDraft, draft, send: sendText, typed },
		state: { editing, replyingTo },
	}: ThreadScreenData,
	field: RefObject<FieldHandle | null>
) {
	const [starts] = useState(() => inField(draft()));
	const [canSend, setCanSend] = useState(hasVisibleText(starts.text));
	const returnedAt = useRef(0);
	/**
	 * What the field has said since Send, until the message is in the outbox: the draft on the phone
	 * keeps the message until then, in case the app dies in between. Null when none is leaving.
	 */
	const sinceSendRef = useRef<Said[] | null>(null);

	/** Their own words have the field again, ahead of any key pressed since the edit was sent. */
	const giveBack = (keep: boolean) => {
		changeDraft(leaveEdit);
		const { key, text } = inField(draft());
		field.current?.show(text, key, keep);
	};

	const focusAfterStrip = () => {
		setTimeout(() => field.current?.focus(), STRIP_MS);
	};

	return {
		cancelEdit: () => {
			const given = draft().editing;
			giveBack(false);
			if (given) {
				changeDraft((kept) => dropEdit(kept, given));
			}
		},
		cancelReply: () => changeDraft(dropReply),
		canSend,
		change: (text: string, whose: Whose) => {
			if (sinceSendRef.current) {
				sinceSendRef.current.push([text, whose]);
			} else {
				changeDraft((kept) => heard(kept, text, whose));
			}
			if (whose !== inField(draft()).key) {
				return;
			}
			const visible = hasVisibleText(text);
			setCanSend(visible);
			if (visible) {
				typed();
			}
		},
		edit: (blocked: BlockedMessage) => {
			const before = inField(draft());
			if (before.key !== blocked.itemId || before.text === "") {
				changeDraft((kept) => startEdit(kept, blocked));
				const { key, text } = inField(draft());
				field.current?.show(text, key, false);
			}
			focusAfterStrip();
		},
		editing: editing !== undefined,
		/** The next message they send is a reply to this one. */
		reply: (itemId: TimelineItem["itemId"]) => {
			if (draft().editing) {
				giveBack(false);
			}
			changeDraft((kept) => startReply(kept, itemId));
			focusAfterStrip();
		},
		/** The edit has the field for now, and the reply waits with their own words. */
		replyingTo: editing === undefined ? replyingTo : undefined,
		send: async () => {
			if (Date.now() - returnedAt.current < SECOND_TAP_MS) {
				// The second tap was for the edit too, and their own words have come back since.
				return;
			}
			// Both as they are now: they can choose others while the words are on their way.
			const { editing: replaces, replyTo } = draft();
			const since: Said[] | null = sinceSendRef.current ? null : [];
			if (since) {
				sinceSendRef.current = since;
			}
			const taken = field.current?.takeOut();
			if (replaces) {
				// Now, not after the wait: Edit can be tapped on another during it.
				returnedAt.current = Date.now();
				giveBack(true);
			}
			const text = ((await taken) ?? "").trim();
			if (hasVisibleText(text)) {
				if (replaces) {
					sendText(text, { replaces });
				} else {
					sendText(text, { quoteOf: replyTo });
					if (draft().replyTo === replyTo) {
						changeDraft(dropReply);
					}
				}
			}
			if (since) {
				sinceSendRef.current = null;
			}
			changeDraft((kept) =>
				(since ?? []).reduce(
					(next, said) => heard(next, ...said),
					replaces ? dropEdit(kept, replaces) : kept
				)
			);
		},
		starts,
	};
}

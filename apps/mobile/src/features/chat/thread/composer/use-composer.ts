import { hasVisibleText } from "@xolace/backend/shared";
import { type RefObject, useEffect, useRef, useState } from "react";
import { announce } from "@/lib/announce";
import { COPY } from "../../copy";
import type { TimelineItem } from "../../item-text";
import {
	type Draft,
	dropEdit,
	dropReply,
	type Editable,
	heard,
	inField,
	leaveEdit,
	startEdit,
	startReply,
	type Whose,
} from "../../outbox/drafts";
import type { ThreadScreenData } from "../thread-data";
import type { FieldHandle } from "./composer-row-props";
import { overBy } from "./length";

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
 * the timeline, and only one to edit comes back. One that is too long for the server never leaves:
 * Send is off, and a line over the field says by how much.
 */
export function useComposer(
	// Not `actions` whole, which is new with each message: `change` would be too, and the glass
	// field can miss a key while its listener is put back.
	{
		actions: { canAsk, changeDraft, draft, editMessage, send: sendText, typed },
		state: { editing, replyingTo },
	}: ThreadScreenData,
	field: RefObject<FieldHandle | null>
) {
	const [starts] = useState(() => inField(draft()));
	const [canSend, setCanSend] = useState(hasVisibleText(starts.text));
	const [over, setOver] = useState(() => overBy(starts.text));
	/** A ref, so that `change` stays the same while they type: the glass field can miss a key otherwise. */
	const wasOver = useRef(over > 0);
	const returnedAt = useRef(0);
	/** What was last put in the field, which the field says back as if they had typed it. */
	const putIn = useRef(starts.text);
	/** Whose words the field has. */
	const holding = useRef<Whose>(starts.key);
	/**
	 * What the field has said since Send, until the message is in the outbox: the draft on the phone
	 * keeps the message until then, in case the app dies in between. Null when none is leaving.
	 */
	const sinceSendRef = useRef<Said[] | null>(null);

	/** Puts the draft's words in the field. `keep` leaves what is there after them. */
	const showDraft = (keep: boolean) => {
		const { key, text } = inField(draft());
		holding.current = key;
		putIn.current = text;
		field.current?.show(text, key, keep);
	};

	/** Their own words have the field again, ahead of any key pressed since the edit was sent. */
	const giveBack = (keep: boolean) => {
		changeDraft(leaveEdit);
		showDraft(keep);
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: the message in the field can be deleted from under it, here or on another phone, and the field takes text only by its handle.
	useEffect(() => {
		if (inField(draft()).key !== holding.current) {
			showDraft(false);
		}
	});

	/** A new message, or what an edit makes of one. */
	const letGo = (
		text: string,
		as: Pick<Draft, "editing" | "replyTo" | "theyHaveIt">
	) => {
		if (as.editing && as.theyHaveIt) {
			editMessage(as.editing, text);
		} else if (as.editing) {
			sendText(text, { replaces: as.editing });
		} else {
			sendText(text, { quoteOf: as.replyTo });
			if (draft().replyTo === as.replyTo) {
				changeDraft(dropReply);
			}
		}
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
		canSend: canSend && over === 0,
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
			const now = overBy(text);
			setOver(now);
			// Once as it becomes too long, not with every key after.
			if (now > 0 && !wasOver.current) {
				announce(COPY.composer.tooLong(now), { queue: true });
			}
			wasOver.current = now > 0;
			if (visible && text !== putIn.current) {
				typed();
			}
		},
		edit: (message: Editable) => {
			const before = inField(draft());
			if (before.key !== message.itemId || before.text === "") {
				changeDraft((kept) => startEdit(kept, message));
				showDraft(false);
			}
			focusAfterStrip();
		},
		editing: editing !== undefined,
		/** How many characters too long the message in the field is. */
		over,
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
			// All as they are now: they can choose others while the words are on their way.
			const { editing: edited, replyTo, theyHaveIt } = draft();
			// A change doesn't wait for a connection as a message does, so its words stay in the field.
			if ((theyHaveIt && !canAsk()) || over > 0) {
				return;
			}
			const since: Said[] | null = sinceSendRef.current ? null : [];
			if (since) {
				sinceSendRef.current = since;
			}
			const taken = field.current?.takeOut();
			if (edited) {
				// Now, not after the wait: Edit can be tapped on another during it.
				returnedAt.current = Date.now();
				giveBack(true);
			}
			const text = ((await taken) ?? "").trim();
			if (hasVisibleText(text)) {
				letGo(text, { editing: edited, replyTo, theyHaveIt });
			}
			if (since) {
				sinceSendRef.current = null;
			}
			changeDraft((kept) =>
				(since ?? []).reduce(
					(next, said) => heard(next, ...said),
					edited ? dropEdit(kept, edited) : kept
				)
			);
		},
		starts,
	};
}

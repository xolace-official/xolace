import { hasVisibleText } from "@xolace/backend/shared";
import { type RefObject, useRef, useState } from "react";
import {
	type BlockedMessage,
	endEdit,
	heard,
	inField,
	startEdit,
	type Whose,
} from "../../outbox/drafts";
import type { ThreadScreenData } from "../thread-data";
import type { FieldHandle } from "./composer-row-props";

/** Longer than between the taps of a double tap. */
const SECOND_TAP_MS = 500;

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
		state: { editing },
	}: ThreadScreenData,
	field: RefObject<FieldHandle | null>
) {
	const [starts] = useState(() => inField(draft()));
	const [canSend, setCanSend] = useState(hasVisibleText(starts.text));
	const returnedAt = useRef(0);

	/** Their own words have the field again, ahead of any key pressed since the edit was sent. */
	const giveBack = (keep: boolean) => {
		changeDraft(endEdit);
		const { key, text } = inField(draft());
		field.current?.show(text, key, keep);
	};

	return {
		cancelEdit: () => giveBack(false),
		canSend,
		change: (text: string, whose: Whose) => {
			changeDraft((kept) => heard(kept, text, whose));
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
			field.current?.focus();
		},
		editing: editing !== undefined,
		send: async () => {
			if (Date.now() - returnedAt.current < SECOND_TAP_MS) {
				// The second tap was for the edit too, and their own words have come back since.
				return;
			}
			const replaces = draft().editing;
			const taken = field.current?.takeOut();
			if (replaces) {
				// Now, not after the wait: Edit can be tapped on another during it.
				returnedAt.current = Date.now();
				giveBack(true);
			}
			const text = ((await taken) ?? "").trim();
			if (hasVisibleText(text)) {
				sendText(text, replaces);
			}
		},
		starts,
	};
}

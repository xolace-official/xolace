import { useState } from "react";
import { offOf, type Status, type Thread } from "../chat-model";
import { itemText, type ServerItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import { unsentIn } from "../outbox/unsent";
import type { Outgoing } from "./outgoing";

/**
 * What they sent that is still being checked, oldest first: it never arrives once the chat is
 * taken. Not what this phone has too (`unsentIn`).
 */
export function stillChecked(
	items: ServerItem[],
	outgoing: Outgoing[],
	sentEdits: Draft["sentEdits"] = {}
): string {
	const here = new Set(outgoing.map(({ clientId }) => clientId));
	const sent = items.toReversed().filter(({ mine }) => mine);
	return [
		...sent
			.filter(
				({ clientId, state }) =>
					state === "pending" && !here.has(clientId ?? "")
			)
			.map((item) => itemText(item, "")),
		...sent
			.filter(
				({ edit, itemId }) => edit && !(edit.blocked || sentEdits[itemId])
			)
			.map(({ edit }) => edit?.text),
	]
		.filter(Boolean)
		.join("\n\n");
}

/**
 * Something they wrote is still being sent or checked, so a crisis card may yet come of it.
 * `checking` is `stillChecked`: without the server's items nobody knows.
 */
export const onItsWay = (
	checking: string | undefined,
	outgoing: Outgoing[],
	sentEdits: Draft["sentEdits"] = {}
): boolean =>
	checking !== "" ||
	[...outgoing, ...Object.values(sentEdits)].some(({ refusal }) => !refusal);

/**
 * A chat taken from them while it is on the screen. Returns what they hadn't sent in it, for as
 * long as they stay: this phone keeps it no longer (`forgetGone`). Undefined for a chat they
 * still have, and one that was never theirs. `checking` is `stillChecked`, while the server's
 * items are here. `reopened`: they had it open just before, on another screen.
 */
export function useGone(
	linkId: string,
	thread: Thread | null | undefined,
	checking: string | undefined,
	reopened: boolean
): string | undefined {
	const [had, setHad] = useState(reopened);
	const [checked, setChecked] = useState("");
	const [left, setLeft] = useState<string | null>(null);
	if (thread && !had) {
		setHad(true);
	}
	if (thread && checking !== undefined && checking !== checked) {
		setChecked(checking);
	}
	if (thread === null && had && left === null) {
		setLeft([checked, unsentIn(linkId)].filter(Boolean).join("\n\n"));
	}
	return thread === null && left !== null ? left : undefined;
}

/** This one chat was, which a screen reader is told. A ban's own page says what it says. */
export const isTaken = (
	left: string | undefined,
	status: Status | undefined
): boolean => left !== undefined && !offOf(status);

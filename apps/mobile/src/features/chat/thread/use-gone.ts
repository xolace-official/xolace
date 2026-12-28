import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import type { Thread } from "../chat-model";
import { COPY } from "../copy";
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
 * A chat taken from them while it is on the screen. Returns what they hadn't sent in it, for as
 * long as they stay: this phone keeps it no longer (`forgetGone`). Undefined for a chat they
 * still have, and one that was never theirs. `checking` is `stillChecked`, while the server's
 * items are here.
 */
export function useGone(
	linkId: string,
	thread: Thread | null | undefined,
	checking: string | undefined
): string | undefined {
	const [had, setHad] = useState(false);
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
	const gone = left !== null;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that the chat they were in has gone.
	useEffect(() => {
		if (gone) {
			announce(COPY.gone.left.title, { queue: true });
		}
	}, [gone]);
	return thread === null && left !== null ? left : undefined;
}

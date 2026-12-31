import { api } from "@xolace/backend/api";
import { CHAT_EDIT_WINDOW_MS, ERROR_CODES } from "@xolace/backend/shared";
import { useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "@/components/shared/toast";
import { announceAfterHelp } from "@/lib/announce";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { Closed, Thread } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import {
	caughtUp,
	type Draft,
	dropSentEdit,
	editAnswered,
	forgetMessage,
	hasEdit,
	type SentEdit,
	sendEdit,
} from "../outbox/drafts";
import { changeDraft, draftIn } from "../outbox/unsent";
import { useInFront } from "../use-in-front";
import type { AskSure } from "./ask-sure";
import { editAsOfNow, editReasonText, editRefusalOf } from "./refusal";
import type { Said } from "./said";

type ItemId = TimelineItem["itemId"];

/** What the server says of a message that has gone: there is nothing left to do to it. */
const isGone = (error: unknown) =>
	convexErrorCode(error) === ERROR_CODES.chatMessageUnavailable;

function failed(title: string, error: unknown) {
	toast(title, {
		// A code is the server's no, which a better connection wouldn't change.
		description: convexErrorCode(error) ? undefined : COPY.settings.failed.body,
		variant: "danger",
	});
}

/**
 * Changing and deleting what they sent. Both need the server, so neither waits in the outbox. The
 * words of an edit stay on this phone until it has them. `newest` is the end of the thread as this
 * phone has it, and `onScreen` the part they are in. `said` keeps what a screen reader is told of a
 * refusal while something is over the chat.
 */
export function useEdits(
	conversationId: Thread["conversationId"] | undefined,
	{
		newest,
		onScreen,
	}: Record<"newest" | "onScreen", TimelineItem[] | undefined>,
	connected: boolean,
	{ askSure, said }: { askSure: AskSure; said: Said }
) {
	const mine = useChatGeneration();
	const edit = useMutation(api.chat.messages.edit);
	const dropEdit = useMutation(api.chat.messages.dropEdit);
	const remove = useMutation(api.chat.messages.remove);
	const change = (next: (draft: Draft) => Draft) =>
		changeDraft(mine, conversationId ?? "", next);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops from this phone the edits of what the server says is deleted, here or on another phone, and those it has.
	useEffect(() => {
		if (conversationId) {
			const kept = draftIn(conversationId);
			const next = caughtUp(kept, [...(newest ?? []), ...(onScreen ?? [])]);
			if (next !== kept) {
				changeDraft(mine, conversationId, () => next);
			}
		}
	}, [conversationId, mine, newest, onScreen]);

	/** As it is now, for a question they answer later. */
	const connectedNow = useRef(connected);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the connection for the alert's button, which has the values from when it was asked.
	useEffect(() => {
		connectedNow.current = connected;
	}, [connected]);

	const inFront = useInFront();
	/** Something is over the chat, the app lock too. Not once they have left it, when nothing else would tell them. */
	const covered = useRef(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps whether the chat is in front for the server's answer to an edit, which can come after they have left.
	useEffect(() => {
		covered.current = !inFront;
		return () => {
			covered.current = false;
		};
	}, [inFront]);

	/** With what each of them names, or nothing where it can't be asked. */
	const about = (itemId: ItemId) => {
		const clerkUserId = ownerOf(mine);
		return clerkUserId && conversationId
			? { clerkUserId, conversationId, itemId }
			: undefined;
	};
	const itemOf = (itemId: ItemId) =>
		(onScreen ?? newest)?.find((item) => item.itemId === itemId);
	const canAsk = () => {
		if (!connectedNow.current) {
			toast(NEEDS_CONNECTION);
		}
		return connectedNow.current;
	};

	const takeBack = async (itemId: ItemId) => {
		const message = about(itemId);
		// Again: Convex would hold it until there is a connection, and lose it if the app closes.
		if (!(message && canAsk())) {
			return;
		}
		try {
			await remove(message);
		} catch (error) {
			if (!isGone(error)) {
				failed(COPY.delete.failed, error);
				return;
			}
		}
		change((draft) => forgetMessage(draft, itemId));
	};

	return {
		canAsk,
		deleteMessage: (itemId: ItemId, theyHaveIt: boolean) => {
			if (!canAsk()) {
				return;
			}
			const { body } = COPY.delete;
			askSure(
				{ ...COPY.delete, body: theyHaveIt ? body.everyone : body.unsent },
				() => takeBack(itemId)
			);
		},
		discardEdit: async (itemId: ItemId) => {
			const here =
				conversationId && draftIn(conversationId).sentEdits?.[itemId];
			const item = itemOf(itemId);
			const there = item?.edit;
			// With this phone's goes the one it was sent over, which would show again. Another is from
			// their other phone, and shows once this phone's no longer hides it.
			const hidden =
				here && item && !hasEdit(item, here) && here.over !== there?.editId;
			if (there && !hidden) {
				const message = about(itemId);
				if (!(message && canAsk())) {
					return;
				}
				try {
					await dropEdit({ ...message, editId: there.editId });
				} catch (error) {
					if (!isGone(error)) {
						failed(COPY.settings.failed.title, error);
						return;
					}
				}
			}
			// Not another they have sent since.
			change((draft) =>
				here && draft.sentEdits?.[itemId] === here
					? dropSentEdit(draft, itemId)
					: draft
			);
		},
		editMessage: async (itemId: ItemId, text: string) => {
			const message = about(itemId);
			if (!message) {
				return;
			}
			const last = draftIn(message.conversationId).sentEdits?.[itemId];
			const sent: SentEdit = {
				// Under a last one they haven't seen what the server has: it can have come from their
				// other phone since.
				over: last ? last.over : itemOf(itemId)?.edit?.editId,
				text,
			};
			change((draft) => sendEdit(draft, itemId, sent));
			try {
				await edit({ ...message, text });
				change((draft) => editAnswered(draft, itemId, sent));
			} catch (error) {
				if (ownerOf(mine) === null) {
					return;
				}
				if (isGone(error)) {
					change((draft) => forgetMessage(draft, itemId));
					return;
				}
				const refusal = editRefusalOf(error);
				change((draft) => editAnswered(draft, itemId, sent, refusal));
				if (covered.current) {
					said.editRefused(itemId);
				} else {
					announceAfterHelp(COPY.unsentEdit.spoken(editReasonText(refusal)));
				}
			}
		},
	};
}

/**
 * The same items, with my edits as the server gives one it is checking, or has blocked. `closed`:
 * why they can't write now, which may not be what an edit was refused for. `now`: by the server's
 * clock, for one that there is no time left to try again.
 */
export function withEdits<Items extends TimelineItem[] | undefined>(
	items: Items,
	sent: Draft["sentEdits"],
	{ closed, now }: { closed: Closed | undefined; now: number }
): Items {
	if (!(items && sent)) {
		return items;
	}
	return items.map((item) => {
		const one = sent[item.itemId];
		if (!one || item.removed || hasEdit(item, one)) {
			return item;
		}
		const { refusal, text } = one;
		const isLate = now >= item.createdAt + CHAT_EDIT_WINDOW_MS;
		const blocked = refusal && {
			reason: "other" as const,
			text: editReasonText(editAsOfNow(refusal, closed, isLate)),
		};
		return { ...item, edit: { ...item.edit, blocked, text } };
	}) as Items;
}

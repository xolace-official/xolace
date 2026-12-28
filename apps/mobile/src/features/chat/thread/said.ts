import type { announce } from "@/lib/announce";
import { closedIn, isAnnouncements, type Thread } from "../chat-model";
import { COPY } from "../copy";
import { itemText, type TimelineItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import { type Arrivals, keyOf } from "./arrivals";
import { editReasonText } from "./refusal";

type Line = Parameters<typeof announce>;

/** The chat as it stands. */
export interface Standing {
	/** It was taken from them while they had it open. */
	gone: boolean;
	/** Nothing is open over it, and the phone is unlocked with the app in front. */
	inFront: boolean;
	items: TimelineItem[] | undefined;
	sentEdits: Draft["sentEdits"];
	thread: Thread | null | undefined;
}

/** Whether they can write. They can block in a chat that has ended, which changes only `says`. */
function fieldOf(thread: Thread) {
	const closed = closedIn(thread);
	return {
		is: thread.youBlocked ? "you_blocked" : thread.composer.state,
		says: closed ? (closed.title ?? closed.text) : COPY.composer.open,
	};
}

/**
 * What a screen reader is told of a chat they have open, each thing once. While something is over
 * the chat it is kept: Android can't queue it, so it would cut off a line read out in Help, and the
 * app lock drops it. Once they are back, what still stands is said in one go, for the same reason.
 */
export function saidTracker() {
	/** Not said yet: messages by key, cards by item, edits by their own id. */
	const blocked = new Set<string>();
	const blockedEdits = new Set<string>();
	const cards = new Set<string>();
	/** What Xolace tells everyone. Nobody's messages in any other chat are read out. */
	const announced = new Set<string>();
	/** By message, the edits the server didn't take. */
	const refusedEdits = new Set<string>();
	/** The field, as they last knew it. */
	let field: string | undefined;
	let toldGone = false;
	let wasCovered = false;

	/** In one line, the first to come first. */
	const fromXolace = (items: TimelineItem[]): Line[] => {
		const lines = items
			.filter((item) => announced.delete(item.itemId) && !item.removed)
			.map((item) =>
				COPY.announcements.arrived(
					item.title ?? itemText(item, COPY.announcements.name)
				)
			);
		return lines.length > 0
			? [[lines.reverse().join(" "), { queue: true }]]
			: [];
	};
	const fromItems = (items: TimelineItem[]): Line[] => {
		const messages: Line[] = [];
		const edits: Line[] = [];
		let card = false;
		for (const item of items) {
			// Deleted, it still says why it was blocked.
			if (item.blocked && blocked.delete(keyOf(item)) && !item.removed) {
				messages.push([COPY.blocked.spoken(item.blocked.text)]);
			}
			if (item.edit?.blocked && blockedEdits.delete(item.edit.editId)) {
				edits.push([COPY.unsentEdit.spoken(item.edit.blocked.text)]);
			}
			card = cards.delete(item.itemId) || card;
		}
		return [
			...messages,
			...edits,
			...(card ? [[COPY.card.arrived, { queue: true }] satisfies Line] : []),
		];
	};
	const fromEdits = (sentEdits: Draft["sentEdits"]): Line[] => {
		const refusals = [...refusedEdits].map((id) => sentEdits?.[id]?.refusal);
		refusedEdits.clear();
		return refusals.flatMap((refusal) =>
			refusal ? [[COPY.unsentEdit.spoken(editReasonText(refusal))]] : []
		);
	};
	const fromField = (thread: Thread): Line[] => {
		const { is, says } = fieldOf(thread);
		const changed = field !== undefined && field !== is;
		field = is;
		return changed ? [[says, { queue: true }]] : [];
	};

	return {
		arrived: (now: Omit<Arrivals, "sent">) => {
			for (const key of now.blocked) {
				blocked.add(key);
			}
			for (const id of now.blockedEdits) {
				blockedEdits.add(id);
			}
			for (const id of now.cards) {
				cards.add(id);
			}
			for (const id of now.theirs) {
				announced.add(id);
			}
		},
		/** For one that isn't said as it is refused. */
		editRefused: (itemId: TimelineItem["itemId"]) => {
			refusedEdits.add(itemId);
		},
		/** What to say now. Asked again of the same chat, there is nothing. */
		next: ({ gone, inFront, items, sentEdits, thread }: Standing): Line[] => {
			if (!inFront) {
				wasCovered = true;
				return [];
			}
			const lines = [
				...(thread && isAnnouncements(thread) ? fromXolace(items ?? []) : []),
				...fromItems(items ?? []),
				...fromEdits(sentEdits),
				...(thread ? fromField(thread) : []),
			];
			if (gone && !toldGone) {
				toldGone = true;
				lines.push([COPY.gone.left.title, { queue: true }]);
			}
			const isBack = wasCovered;
			wasCovered = false;
			return isBack && lines.length > 0
				? [[lines.map(([text]) => text).join(" "), { queue: true }]]
				: lines;
		},
	};
}
export type Said = ReturnType<typeof saidTracker>;

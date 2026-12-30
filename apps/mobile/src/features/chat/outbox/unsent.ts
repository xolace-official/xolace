import { useState } from "react";
import { clearReplyNotices, dropReplies } from "@/modules/chat-push";
import { cachedNow } from "../cache/chat-cache";
import { type ChatPart, chatPart, ownerOf } from "../cache/chat-store";
import type { Thread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import { serverTime } from "../server-clock";
import { placed } from "../thread/place";
import type { Refusal } from "../thread/refusal";
import { type Draft, isEmpty, NO_DRAFT, unsentWords } from "./drafts";
import {
	added,
	again,
	aged,
	below,
	failedOnce,
	type Outbox,
	refused,
	sent,
	settled,
	type UnsentMessage,
	unquoted,
	without,
} from "./queue";
import { readUnsent, writeUnsent } from "./unsent-db";

/**
 * What only this phone has of someone's chats: nothing here can be fetched again. So it goes only
 * with the person (the wipe). Not with the copy of the chats: when the server turns chat off that
 * copy is deleted, but what they wrote stays, encrypted, and sends once chat is back (the owner's
 * decision on #1304). Until then a message ages like any other (`queue.ts`).
 */
export interface OnlyHere extends Unsent {
	/** They have been through the intro (`intro/`). The server may still be to hear it. */
	introSeen: boolean;
	/**
	 * By chat that was taken from them, what they hadn't sent there, for the screen it is open on:
	 * that can hear of it later than `forgetChat`, or a ban. In memory only.
	 */
	taken: ReadonlyMap<string, string>;
}

/** The part of it that is about their messages. */
export interface Unsent {
	/** By chat, those with anything in them. */
	drafts: ReadonlyMap<string, Draft>;
	outbox: Outbox;
	/** By chat. */
	reads: ReadonlyMap<string, ReadPoint>;
}

/** How far they have read in a chat, until the server has it. */
export interface ReadPoint {
	conversationId: Thread["conversationId"];
	itemId: TimelineItem["itemId"];
	/** The higher is further: `ordinal`, as the server compares them. */
	ordinal: number;
	/**
	 * The server couldn't be told as they read it. Receipts may have been off then and be on by
	 * the time it hears, so it must not go by what the settings are now.
	 */
	queued: boolean;
}

const NOTHING: OnlyHere = {
	drafts: new Map(),
	introSeen: false,
	outbox: new Map(),
	reads: new Map(),
	taken: new Map(),
};

const unsent: ChatPart<OnlyHere> = chatPart<OnlyHere>({
	closing: (kept) => ({
		...NOTHING,
		taken: new Map(
			[...kept.taken.keys(), ...writtenIn(kept)].map((id) => [id, unsentIn(id)])
		),
	}),
	empty: NOTHING,
	read: readUnsent,
	write: writeUnsent,
});

export const useOutboxMessages = () => unsent.use(({ outbox }) => outbox);

export const useReadPointsKept = () => unsent.use(({ reads }) => reads);
export const readPointsNow = () => unsent.now().reads;

const change = (mine: number, next: (outbox: Outbox) => Outbox) =>
	unsent.change(mine, (kept) => {
		const outbox = next(kept.outbox);
		return outbox === kept.outbox ? kept : { ...kept, outbox };
	});

export const queueMessage = (
	mine: number,
	message: Parameters<typeof added>[1]
) => change(mine, (outbox) => added(outbox, message));

export const hasMessage = (clientId: string) =>
	unsent.now().outbox.has(clientId);

/** Whether it would still be there if the app were closed now, or has left the outbox since. */
export const isMessageKept = async (clientId: string) =>
	(await unsent.saved()).outbox.has(clientId) || !hasMessage(clientId);

/** The server has them. */
export const letGo = (mine: number, clientIds: string[]) =>
	change(mine, (outbox) => without(outbox, clientIds));

/** They don't want it sent any more. */
export function deleteUnsent(mine: number, clientId: string) {
	letGo(mine, [clientId]);
	// Where the phone couldn't save it, the push code still has it for the next start.
	dropReplies([clientId]);
	clearReplyNotices([clientId]);
}

export const sendAgain = (mine: number, clientId: string) => {
	const now = Date.now();
	change(mine, (outbox) => again(outbox, clientId, now));
};

/** For the open chat, as its last item or what waits in it changes. */
export const stayBelow = (
	mine: number,
	conversationId: string,
	newest: number
) => change(mine, (outbox) => below(outbox, conversationId, newest));

/** The place of the last item this phone knows of in a chat, whether or not it is open. */
function newestIn(conversationId: string): number {
	const { chats, inbox } = cachedNow();
	const row = inbox?.find((chat) => chat.conversationId === conversationId);
	return Math.max(
		placed(chats.get(conversationId)?.items ?? [])[0]?.place ?? 0,
		row?.lastItem?.createdAt ?? 0
	);
}

/** Whether it is still theirs to hear about: not once its person has left the phone. */
const isHere = (mine: number, clientId: string) =>
	ownerOf(mine) !== null && unsent.now().outbox.has(clientId);

export function markSent(mine: number, clientId: string, createdAt: number) {
	const here = isHere(mine, clientId);
	change(mine, (outbox) => sent(outbox, clientId, createdAt));
	return here;
}

export function markRefused(mine: number, clientId: string, refusal: Refusal) {
	const here = isHere(mine, clientId);
	const chat = unsent.now().outbox.get(clientId)?.conversationId ?? "";
	const newest = newestIn(chat);
	change(mine, (outbox) => refused(outbox, clientId, refusal, newest));
	return here;
}

/** Once the server's time is known. A phone's clock can have been put right since: never after now. */
export function settlePlaces(mine: number) {
	const now = serverTime(Date.now());
	change(mine, (outbox) =>
		settled(outbox, (writtenAt) => Math.min(serverTime(writtenAt), now))
	);
}

export const markFailed = (mine: number, clientId: string) =>
	change(mine, (outbox) => failedOnce(outbox, clientId));

export const dropQuote = (mine: number, clientId: string) =>
	change(mine, (outbox) => unquoted(outbox, clientId));

/** Whether there were any. */
export function refuseOld(
	mine: number,
	now: number,
	leaving: (message: UnsentMessage) => boolean
): boolean {
	const before = unsent.now().outbox;
	change(mine, (outbox) => aged(outbox, now, newestIn, leaving));
	return unsent.now().outbox !== before;
}

/** They have read this far. Never moves a chat's point back. */
export const keepRead = (mine: number, point: ReadPoint) =>
	unsent.change(mine, (kept) => {
		const before = kept.reads.get(point.conversationId);
		return before && before.ordinal > point.ordinal
			? kept
			: {
					...kept,
					reads: new Map(kept.reads).set(point.conversationId, point),
				};
	});

/** The server has it, or never will. One further on, read since, stays. */
export const dropRead = (mine: number, point: ReadPoint) =>
	unsent.change(mine, (kept) => {
		if (kept.reads.get(point.conversationId) !== point) {
			return kept;
		}
		const reads = new Map(kept.reads);
		reads.delete(point.conversationId);
		return { ...kept, reads };
	});

export const useIntroSeen = () => unsent.use(({ introSeen }) => introSeen);

/** True the first time this phone hears of it. */
export function keepIntroSeen(mine: number): boolean {
	const first = ownerOf(mine) !== null && !unsent.now().introSeen;
	unsent.change(mine, (kept) =>
		kept.introSeen ? kept : { ...kept, introSeen: true }
	);
	return first;
}

/** What they are writing in a chat. Not a hook: only the field shows it, a key at a time. */
export const draftIn = (conversationId: string): Draft =>
	unsent.now().drafts.get(conversationId) ?? NO_DRAFT;

/** By chat. It changes with each key. */
export const useDrafts = () => unsent.use(({ drafts }) => drafts);

/** Alone, as `unsent.use` always is: beside another hook the React Compiler takes it for a plain
 * call, by its name, and skips it. */
const useDraftsIf = (shown: boolean) =>
	unsent.use(({ drafts }) => (shown ? drafts : undefined));

/**
 * The drafts for a screen that lists them: as they were while it is covered, since they change
 * with each key in the chat over it.
 */
export function useDraftsWhile(shown: boolean): Unsent["drafts"] {
	const now = useDraftsIf(shown);
	const [last, setLast] = useState(() => unsent.now().drafts);
	if (now && now !== last) {
		setLast(now);
	}
	return now ?? last;
}

/** Their edits in a chat that the server hasn't taken. */
export const useSentEditsIn = (conversationId: string) =>
	unsent.use(({ drafts }) => drafts.get(conversationId)?.sentEdits);

/** The message they are editing in a chat, if any. */
export const useEditingIn = (conversationId: string) =>
	unsent.use(({ drafts }) => drafts.get(conversationId)?.editing);

/** The message they are writing a reply to in a chat, if any. */
export const useReplyingIn = (conversationId: string) =>
	unsent.use(({ drafts }) => drafts.get(conversationId)?.replyTo);

export const changeDraft = (
	mine: number,
	conversationId: string,
	next: (draft: Draft) => Draft
) =>
	unsent.change(mine, (kept) => {
		const drafts = new Map(kept.drafts);
		const draft = next(drafts.get(conversationId) ?? NO_DRAFT);
		if (isEmpty(draft)) {
			drafts.delete(conversationId);
		} else {
			drafts.set(conversationId, draft);
		}
		return { ...kept, drafts };
	});

/** The ids of the chats that this phone keeps words of theirs for. */
const writtenIn = ({ drafts, outbox }: Unsent) => [
	...new Set([
		...drafts.keys(),
		...[...outbox.values()].map(({ conversationId }) => conversationId),
	]),
];

/** The same, as one text. */
export const useChatsWrittenIn = () =>
	unsent.use((kept) => writtenIn(kept).join(" "));

/** Every word of theirs that the chat doesn't have: messages, edits, then what they are writing. */
const wordsIn = (id: string) =>
	[
		...[...unsent.now().outbox.values()]
			.filter(({ conversationId }) => conversationId === id)
			.map(({ text }) => text),
		...Object.values(draftIn(id).sentEdits ?? {}).map(({ text }) => text),
		unsentWords(draftIn(id)),
	]
		.filter(Boolean)
		.join("\n\n");

/** The same for a chat that was just taken from them, whether or not this phone still keeps it. */
export const unsentIn = (id: string) =>
	wordsIn(id) || (unsent.now().taken.get(id) ?? "");

/**
 * The chat isn't theirs any more, so nothing of it can be sent, or be found to delete. How far
 * they read in it goes by itself, as the server refuses it (`use-read-points.ts`).
 */
export function forgetChat(mine: number, id: string) {
	const words = unsentIn(id);
	const inIt = ({ outbox }: Unsent) =>
		[...outbox.values()]
			.filter(({ conversationId }) => conversationId === id)
			.map(({ clientId }) => clientId);
	dropReplies(inIt(unsent.now()));
	unsent.change(mine, (kept) => {
		const drafts = new Map(kept.drafts);
		drafts.delete(id);
		return {
			...kept,
			drafts,
			outbox: without(kept.outbox, inIt(kept)),
			taken: new Map(kept.taken).set(id, words),
		};
	});
}

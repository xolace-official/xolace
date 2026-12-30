/**
 * What the app and its push code tell each other: replies written on a chat notification that Xolace
 * isn't known to have (`ios/App`, `android`), and on Android which chat is open. A build without the
 * module has none.
 */
import { NativeModule, requireOptionalNativeModule } from "expo";

export interface WrittenReply {
	/** The one it was sent under, so sending it again never makes it two messages. */
	clientId: string;
	conversationId: string;
	text: string;
	/** By the phone's clock. */
	writtenAt: number;
}

declare class ChatPushNative extends NativeModule<{
	onReplyEnded: () => void;
}> {
	clearReplyNotices(clientIds: string[]): void;
	dropReplies(clientIds: string[]): void;
	repliesLeftBy(owner: string): WrittenReply[];
	/** Android only: iOS asks the app itself. */
	setOpenChat?(conversationId: string | null): void;
	/** Android only: there the server has to know. */
	showsMessages?(): boolean;
	wipeReplies(): void;
}

const native = requireOptionalNativeModule<ChatPushNative>("ChatPush");

/**
 * Those this person wrote, but for any still being sent. It also tells the phone that the chats on
 * it are theirs: anyone else's replies are deleted.
 */
export const repliesLeftBy = (owner: string): WrittenReply[] =>
	native?.repliesLeftBy(owner) ?? [];

/** The app has these now. */
export const dropReplies = (clientIds: string[]): void =>
	native?.dropReplies(clientIds);

/**
 * These were sent after all, or deleted: a notification that says otherwise, or that nobody knows,
 * goes, or never comes.
 */
export const clearReplyNotices = (clientIds: string[]): void =>
	native?.clearReplyNotices(clientIds);

/** Deletes them all with their notices, and what is still being sent leaves nothing behind. */
export const wipeReplies = (): void => native?.wipeReplies();

/** A reply has been sent, or given up on, while the app runs. */
export function onReplyEnded(then: () => void): () => void {
	const heard = native?.addListener("onReplyEnded", then);
	return () => heard?.remove();
}

/**
 * Whether this Android build shows chat messages itself, so that a push may hold only ids
 * (`convex/chat/push.ts`). A build without it would show nothing.
 */
export const showsMessages = (): boolean => native?.showsMessages?.() ?? false;

/** The chat in front of them: Android shows no notification over it. */
export const setOpenChat = (conversationId: string | null): void =>
	native?.setOpenChat?.(conversationId);

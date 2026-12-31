import type { AnnouncementLink } from "@xolace/backend/shared";
import { createContext, type ReactNode, use } from "react";
import type { Act, ActsOn } from "../acts/acts";
import type { ThreadState, Unread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import type { UnsentMessage } from "../outbox/queue";
import type { HoldRating } from "../rating/use-rises";
import type { ReplyingTo } from "./quote";
import type { Reach } from "./timeline/card-row";
import type { MountedList } from "./use-at-newest";
import type { Marked, Part } from "./use-jump";
import { useThread } from "./use-thread";

export type ThreadScreenState = ThreadState & {
	/** The server can do its part of `act` (`canDo`). */
	connected: boolean;
	/** Under the name, while Xolace can't be reached. */
	connection?: string;
	/** The message that is in the field to edit. */
	editing?: TimelineItem["itemId"];
	/** What waits in their other chats, for the back button. */
	elsewhere?: Unread;
	/** The message they are going to, while it is asked for. */
	finding?: TimelineItem["itemId"];
	/** The timeline's list, which says whether they are at the newest message. */
	list: MountedList;
	/** The message they have just gone to. */
	marked?: Marked;
	/** This phone's time, to the minute. */
	minute: number;
	/** Why what needs the server can't be done now. */
	needs?: string;
	/** What they did with this chat in their own list. Not here until it is known, nor of what Xolace tells everyone. */
	own?: Pick<
		ActsOn,
		| "archived"
		| "canBlock"
		| "muted"
		| "profile"
		| "rates"
		| "reports"
		| "stops"
	>;
	/** What the timeline shows. */
	part: Part;
	/** They have asked for the chat back, and the server is still to answer. */
	pickingUp: boolean;
	/** The message they are writing a reply to. */
	replyingTo?: ReplyingTo;
	/** The other person is typing. */
	typing: boolean;
	/** How many of theirs came, and stay unread, while they read further up. */
	unseen: number;
};

export interface ThreadScreenData {
	actions: {
		/** Mutes, archives or rates this chat, opens its Xolacer's page, or rests or ends it for both. It asks before an end. */
		act: (act: Act) => void;
		/** Whether the server can be asked now. Says what is missing when it can't. */
		canAsk: () => boolean;
		/** Keeps what they are writing, on this phone. */
		changeDraft: (next: (draft: Draft) => Draft) => void;
		copy: (text: string) => void;
		/** Asks them first: it can't be undone. `theyHaveIt`: it goes from the other person's too. */
		deleteMessage: (
			itemId: TimelineItem["itemId"],
			theyHaveIt: boolean
		) => void;
		/** `id` is its row's. */
		deleteNotSent: (id: string) => void;
		/** Gives up a change to a message that wasn't sent. */
		discardEdit: (itemId: TimelineItem["itemId"]) => void;
		/** What they are writing. Not state: only the field shows it, a key at a time. */
		draft: () => Draft;
		/** Changes a message the other person has. They keep the old words until it is checked. */
		editMessage: (itemId: TimelineItem["itemId"], text: string) => void;
		/** Goes to a message: at once when it is loaded. `state.marked` is it, once it is there. */
		goTo: (itemId: TimelineItem["itemId"]) => void;
		holdRating: HoldRating;
		/** For a part of the chat with newer messages below it. */
		loadNewer: () => void;
		loadOlder: () => void;
		/** About a ban they think is a mistake. */
		emailSupport: () => void;
		openHelp: () => void;
		/** Opens what a link in an announcement leads to, or says why it can't. */
		openLink: (link: AnnouncementLink) => void;
		openPolicy: () => void;
		/** Opens a resting chat again. A refusal takes the composer's place, with the reason. */
		pickUp: () => void;
		/** Opens the phone's calls, or a text ready to send, for a line on a card. */
		reach: (reach: Reach) => void;
		/** Puts my one reaction on a message, or takes it off with null. It needs the server. */
		react: (itemId: TimelineItem["itemId"], emoji: string | null) => void;
		/** Opens the report sheet for a message of the other person's. */
		reportMessage: (itemId: TimelineItem["itemId"]) => void;
		/**
		 * It waits in the outbox until the server has it. One the server refuses stays in the
		 * timeline, with the reason. `quoteOf` is the message it is a reply to. `replaces` is the
		 * blocked message it is an edit of, which goes once this one is sent.
		 */
		send: (
			text: string,
			to?: Pick<UnsentMessage, "quoteOf" | "replaces">
		) => void;
		/** For one that wasn't sent and still can be. `id` is its row's. */
		sendAgain: (id: string) => void;
		/** The timeline's list came on screen, or went. Must stay the same function: it is a ref. */
		setList: (list: MountedList) => void;
		/** Leaves an older part of the chat for the newest messages. */
		toNewest: () => void;
		/** The field changed, with something in it. */
		typed: () => void;
	};
	state: ThreadScreenState;
}

const Context = createContext<ThreadScreenData | null>(null);

export function ThreadProvider({
	value,
	children,
}: {
	value: ThreadScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ThreadData({
	conversationId,
	covered,
	reopened,
	saved,
	children,
}: {
	conversationId: string;
	/** The launch cover is up, so nobody can read this yet. */
	covered: boolean;
	/** They had it open in their saved chats, until they were signed in. */
	reopened?: boolean;
	/** Only what this phone has, from an offline cold start. */
	saved?: boolean;
	children: ReactNode;
}) {
	return (
		<ThreadProvider
			value={useThread(conversationId, { covered, reopened, saved })}
		>
			{children}
		</ThreadProvider>
	);
}

export function useThreadScreen(): ThreadScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useThreadScreen outside ThreadData");
	}
	return value;
}

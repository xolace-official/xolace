import { useState } from "react";
import { View } from "react-native";
import { CantLoad } from "@/components/shared/loading";
import type { DevState } from "@/dev/dev-state";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { canBlockIn, type Status, threadState } from "../chat-model";
import { COPY } from "../copy";
import { ArchivedProvider } from "../list/archived-data";
import { ArchivedScreen } from "../list/archived-screen";
import {
	ChatListProvider,
	type ChatListScreenData,
} from "../list/chat-list-data";
import { ChatListScreen } from "../list/chat-list-screen";
import { type ChatListInput, chatListState } from "../list/list-model";
import { type Draft, NO_DRAFT } from "../outbox/drafts";
import { RatingProvider, type RatingScreenData } from "../rating/rating-data";
import { RatingScreen } from "../rating/rating-screen";
import {
	RequestProvider,
	type RequestScreenData,
} from "../requests/request-data";
import { RequestScreen } from "../requests/request-screen";
import { type RequestRow, requestsWaiting } from "../requests/requests-model";
import { OpenSavedChats } from "../saved/open-saved-chats";
import type { Outgoing } from "../thread/outgoing";
import { ThreadProvider, type ThreadScreenState } from "../thread/thread-data";
import { ThreadScreen } from "../thread/thread-screen";
import type { MountedList } from "../thread/use-at-newest";
import { WaitingProvider } from "../waiting/waiting-data";
import { type FromMe, rowOf, sheetOf, stripOf } from "../waiting/waiting-model";
import { WaitingScreen } from "../waiting/waiting-screen";
import {
	ANNOUNCEMENTS,
	ANSWERED_INBOX,
	ASKED_AGAIN,
	at,
	BLOCKED,
	CHECKED,
	COULDNT_CHECK,
	DELETED_ONES,
	EDITED,
	EDITED_ONES,
	EDITING,
	ENDED,
	ENDED_EMPTY,
	FIRST_VIEW,
	FOR_XOLACER,
	FROM_ME,
	FROM_ME_GONE,
	IN_CRISIS,
	IN_CRISIS_NO_LINES,
	INBOX,
	LEFT_RESTING,
	LONG_INBOX,
	LONG_THREAD,
	MESSAGES,
	NOT_SENT,
	NOW,
	PERSON_GONE,
	PERSON_GONE_ITEMS,
	PREVIEWS_INBOX,
	REACTED,
	REPLIES,
	REQUESTS,
	RESTED,
	THREAD,
	TYPING,
	toldReporter,
	UNREAD_INBOX,
	UNSENT,
	WARNED,
	XOLACE_THREAD,
	xolaceRow,
} from "./fixtures";

const LIVE = { live: true };
const BANNED = { banned: true, live: true };
const RESTING = {
	...THREAD,
	composer: { state: "resting" as const },
	status: "resting" as const,
};
const noop = () => undefined;

const list =
	(
		input: Partial<ChatListInput>,
		around: Partial<Omit<ChatListScreenData["state"], "phase">> = {}
	) =>
	() => (
		<ChatListProvider
			value={{
				actions: {
					act: noop,
					continueIntro: noop,
					editProfile: noop,
					emailSupport: noop,
					findXolacer: noop,
					open: noop,
					openArchived: noop,
					openHelp: noop,
					openPolicy: noop,
					openRequest: noop,
					openWaiting: noop,
					openWhatsNew: noop,
					seeProfile: noop,
					setPaused: noop,
					setUpProfile: noop,
					showStrip: noop,
				},
				state: {
					...chatListState({
						inbox: undefined,
						now: NOW,
						status: LIVE,
						...input,
					}),
					connected: true,
					connecting: false,
					requests: [],
					saved: false,
					strip: [],
					...around,
				},
			}}
		>
			<ChatListScreen />
		</ChatListProvider>
	);

const archived = (inbox?: ChatListInput["inbox"]) => () => (
	<ArchivedProvider
		value={{
			actions: {
				act: () => Promise.resolve(),
				emailSupport: () => Promise.resolve(),
				loadMore: noop,
				open: noop,
				openHelp: noop,
			},
			state: {
				...chatListState({ archived: true, inbox, now: NOW, status: LIVE }),
				connected: true,
				connecting: false,
			},
		}}
	>
		<ArchivedScreen />
	</ArchivedProvider>
);

const thread =
	(
		conversation: Parameters<typeof threadState>[1],
		items = MESSAGES,
		outgoing: Outgoing[] = [],
		around: Partial<
			Pick<
				ThreadScreenState,
				| "connected"
				| "connection"
				| "editing"
				| "elsewhere"
				| "needs"
				| "own"
				| "part"
				| "pickingUp"
				| "replyingTo"
				| "typing"
				| "unseen"
			>
		> = {},
		draft: Draft = NO_DRAFT,
		told: {
			earlier?: string;
			empty?: boolean;
			left?: string;
			refused?: string;
		} = {},
		status: Status = LIVE
	) =>
	() => {
		// The real list, so that scrolling up brings the button that goes back down.
		const [mounted, setList] = useState<MountedList>(null);
		return (
			<ThreadProvider
				value={{
					actions: {
						act: noop,
						canAsk: () => true,
						changeDraft: noop,
						copy: noop,
						deleteMessage: noop,
						deleteNotSent: noop,
						discardEdit: noop,
						draft: () => draft,
						editMessage: noop,
						emailSupport: noop,
						goTo: noop,
						holdRating: noop,
						loadNewer: noop,
						loadOlder: noop,
						openHelp: noop,
						openLink: noop,
						openPolicy: noop,
						pickUp: noop,
						reach: noop,
						react: noop,
						reportMessage: noop,
						send: noop,
						sendAgain: noop,
						setList,
						toNewest: noop,
						typed: noop,
					},
					state: {
						...threadState(status, conversation, items, outgoing, NOW, told),
						connected: true,
						list: mounted,
						minute: NOW.getTime(),
						own: {
							archived: false,
							canBlock: conversation ? canBlockIn(conversation) : false,
							muted: false,
							profile: conversation?.role === "seeker",
						},
						part: { away: false, id: 0 },
						pickingUp: false,
						typing: false,
						unseen: 0,
						...around,
					},
				}}
			>
				<ThreadScreen />
			</ThreadProvider>
		);
	};

const request = (state: RequestScreenData["state"]) => () => (
	<RequestProvider
		value={{
			actions: {
				accept: noop,
				block: noop,
				close: noop,
				decline: noop,
				emailSupport: noop,
				openHelp: noop,
				report: noop,
			},
			state,
		}}
	>
		<RequestScreen />
	</RequestProvider>
);
const waiting = (id: string, from: FromMe = FROM_ME) => {
	const row = rowOf(from, id, NOW.getTime());
	return () => (
		<WaitingProvider
			value={{
				actions: { close: noop, findOthers: noop, seePage: noop },
				state: row
					? {
							phase: "ready",
							row,
							says: sheetOf(row, from.outgoing.length),
						}
					: { phase: "loading" },
			}}
		>
			<View className="pt-16">
				<WaitingScreen />
			</View>
		</WaitingProvider>
	);
};
const ONE_WAITS: FromMe = {
	answered: [],
	outgoing: FROM_ME.outgoing.slice(0, 1),
};
const strip = (from: FromMe, needs?: string) => ({
	strip: stripOf(from, NOW.getTime(), needs),
});
const rating = (state: RatingScreenData["state"]) => () => (
	<RatingProvider
		value={{ actions: { choose: noop, close: noop, send: noop }, state }}
	>
		<View className="pt-16">
			<RatingScreen />
		</View>
	</RatingProvider>
);
const UNRATED = {
	changes: false,
	name: "Amara",
	phase: "ready",
	sending: false,
} as const;
const CARD = { headerShown: true, title: "" };
const SHEET = { headerShown: false };
const WAITING = requestsWaiting([...REQUESTS], NOW.getTime());
const [FIRST, SECOND] = WAITING as [RequestRow, RequestRow];

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "holding",
		Screen: list({ status: { live: false } }),
		title: "Chat v1 not live yet: the holding screen",
	},
	{
		id: "banned",
		Screen: list({ status: BANNED }),
		title: "Xolace took chat off their account: all of Connect",
	},
	{
		id: "thread-banned",
		Screen: thread(
			null,
			[],
			[],
			{},
			NO_DRAFT,
			{ left: "I was going to say" },
			BANNED
		),
		title: "The same in the chat they had open, with words they hadn't sent",
	},
	{
		id: "request-banned",
		options: CARD,
		Screen: request({ phase: "banned" }),
		title: "The same where a request's card would be",
	},
	{
		id: "intro",
		Screen: list({ intro: { hadOldChats: true, phase: "intro" } }),
		title: "The one-time intro, for someone who had chats on the old chat",
	},
	{
		id: "intro-new",
		Screen: list({ intro: { hadOldChats: false, phase: "intro" } }),
		title: "The one-time intro, for someone who never had one",
	},
	{
		id: "list",
		Screen: list({ inbox: INBOX }),
		title: "One chat",
	},
	{
		id: "list-unread",
		Screen: list({ inbox: UNREAD_INBOX }),
		title: "A chat with 3 unread messages, and one marked unread",
	},
	{
		id: "list-answered",
		Screen: list({ inbox: ANSWERED_INBOX, typing: TYPING }),
		title: "Your last message read, one not read, and one who is typing",
	},
	{
		id: "list-xolace",
		Screen: list({ inbox: [xolaceRow(undefined, 2), ...UNREAD_INBOX] }),
		title: "The Xolace row with something unread, over the chats",
	},
	{
		id: "list-xolace-alone",
		Screen: list({ inbox: [xolaceRow(ANNOUNCEMENTS[1])] }),
		title: "The same read, with no title, and no chats yet",
	},
	{
		id: "announcements",
		Screen: thread(XOLACE_THREAD, ANNOUNCEMENTS, [], { own: undefined }),
		title: "What Xolace tells everyone: every link, and one as long as it gets",
	},
	{
		id: "announcements-read-only",
		Screen: thread(
			{ ...XOLACE_THREAD, canReact: false },
			ANNOUNCEMENTS.slice(1),
			[],
			{ own: undefined }
		),
		title: "The same for someone who can't react",
	},
	{
		id: "announcements-none",
		Screen: thread(XOLACE_THREAD, [], [], { own: undefined }, undefined, {
			empty: true,
		}),
		title: "The only announcement was deleted while they read it",
	},
	{
		id: "announcements-offline",
		Screen: thread(XOLACE_THREAD, ANNOUNCEMENTS.slice(1), [], {
			connected: false,
			connection: "Waiting for network…",
			needs: "Needs a connection",
			own: undefined,
		}),
		title:
			"Announcements offline: held, one shows that a reaction needs a connection",
	},
	{
		id: "list-carried-over",
		Screen: list({
			inbox: INBOX.map((row) => ({ ...row, lastItem: null })),
		}),
		title: "A chat from the old chat, with nothing said here yet",
	},
	{
		id: "list-connecting",
		Screen: list(
			{ inbox: UNREAD_INBOX, status: undefined },
			{ connected: false, connecting: true, needs: "Needs a connection" }
		),
		title: "Xolace can't be reached: this phone's copy, under Connecting…",
	},
	{
		id: "open-saved",
		Screen: () => (
			<View className="flex-1 items-center justify-center bg-background">
				<CantLoad className="items-center">
					<OpenSavedChats />
				</CantLoad>
			</View>
		),
		title:
			"Started while Xolace can't be reached: the way to this phone's chats",
	},
	{
		id: "list-person-gone",
		Screen: list(
			{
				inbox: INBOX.map((row) => ({
					...row,
					...PERSON_GONE,
					lastItem: PERSON_GONE_ITEMS[0] ?? null,
				})),
			},
			strip(FROM_ME_GONE)
		),
		title: "People who deleted their accounts: a chat, and two requests",
	},
	{
		id: "list-previews",
		Screen: list({ inbox: PREVIEWS_INBOX, typing: TYPING, unsent: UNSENT }),
		title: "Every preview a row can have, a camper's tag, Resting and Ended",
	},
	{
		id: "list-long",
		Screen: list({ inbox: LONG_INBOX }),
		title: "40 chats: unread ones further down, some muted, names to search",
	},
	{
		id: "list-archived",
		Screen: list({ inbox: UNREAD_INBOX }, { archived: 12 }),
		title: "The Archived row over the chats",
	},
	{
		id: "list-requests",
		Screen: list({ inbox: UNREAD_INBOX }, { archived: 4, requests: WAITING }),
		title: "A Xolacer with 2 requests waiting: the Requests row and its filter",
	},
	{
		id: "list-requests-offline",
		Screen: list(
			{ inbox: INBOX },
			{
				connected: false,
				connecting: true,
				needs: NEEDS_CONNECTION,
				requests: WAITING,
			}
		),
		title: "The same while Xolace can't be reached: the row gives no count",
	},
	{
		id: "list-waiting",
		Screen: list({ inbox: UNREAD_INBOX }, strip(ONE_WAITS)),
		title: "The strip: a request that waits",
	},
	{
		id: "list-waiting-answered",
		Screen: list({ inbox: LONG_INBOX }, { archived: 4, ...strip(FROM_ME) }),
		title: "The strip at its most: declined, run out, and two that wait",
	},
	{
		id: "list-waiting-empty",
		Screen: list({ inbox: [] }, strip(ONE_WAITS)),
		title: "The strip with no chats yet",
	},
	{
		id: "rating",
		options: SHEET,
		Screen: rating(UNRATED),
		title: "The rating sheet, as it rises",
	},
	{
		id: "rating-change",
		options: SHEET,
		Screen: rating({ ...UNRATED, changes: true, stars: 4 }),
		title: "Changing a rating, from the chat's menu",
	},
	{
		id: "rating-needs",
		options: SHEET,
		Screen: rating({ ...UNRATED, needs: NEEDS_CONNECTION, stars: 3 }),
		title: "The rating sheet without a connection",
	},
	{
		id: "rating-gone",
		options: SHEET,
		Screen: rating({ phase: "gone" }),
		title: "A chat that can't be rated any more",
	},
	{
		id: "waiting",
		options: SHEET,
		Screen: waiting("to-amara", ONE_WAITS),
		title: "A waiting request's sheet",
	},
	{
		id: "waiting-two",
		options: SHEET,
		Screen: waiting("to-ash"),
		title: "The same with two waiting, so nobody else to find",
	},
	{
		id: "waiting-declined",
		options: SHEET,
		Screen: waiting("to-theo"),
		title: "A declined request's sheet",
	},
	{
		id: "waiting-expired",
		options: SHEET,
		Screen: waiting("to-kai"),
		title: "The sheet of one that ran out",
	},
	{
		id: "request",
		options: CARD,
		Screen: request({ phase: "ready", request: FIRST }),
		title: "A request's card, with half an hour left",
	},
	{
		id: "request-again",
		options: CARD,
		Screen: request({ phase: "ready", request: SECOND }),
		title: "A request from someone they have talked with before",
	},
	{
		id: "request-answering",
		options: CARD,
		Screen: request({ answering: "accept", phase: "ready", request: FIRST }),
		title: "A request's card while Accept is on its way",
	},
	{
		id: "request-offline",
		options: CARD,
		Screen: request({
			needs: NEEDS_CONNECTION,
			phase: "ready",
			request: FIRST,
		}),
		title: "A request's card while Xolace can't be reached",
	},
	{
		id: "request-gone",
		options: CARD,
		Screen: request({ phase: "gone" }),
		title: "A request that lapsed or was answered",
	},
	{
		id: "archived",
		Screen: archived(PREVIEWS_INBOX),
		title: "The archived chats",
	},
	{
		id: "archived-empty",
		Screen: archived([]),
		title: "Nothing archived",
	},
	{
		id: "list-set-up",
		Screen: list(
			{ inbox: INBOX },
			{ xolacer: { paused: false, published: false } }
		),
		title: "A Xolacer whose profile isn't published",
	},
	{
		id: "list-paused",
		Screen: list(
			{ inbox: UNREAD_INBOX },
			{ xolacer: { paused: true, published: true } }
		),
		title: "A Xolacer who is paused, with their profile's menu",
	},
	{
		id: "list-empty",
		Screen: list({ inbox: [] }),
		title: "No chats yet",
	},
	{
		id: "list-loading",
		Screen: list({}),
		title: "Chats loading",
	},
	{
		id: "thread",
		Screen: thread(THREAD),
		title: "A thread: an event, theirs and mine",
	},
	{
		id: "thread-first-view",
		Screen: thread(THREAD, FIRST_VIEW),
		title:
			"A chat just accepted, as its seeker finds it: the safety tips first",
	},
	{
		id: "thread-asked-again",
		Screen: thread(THREAD, ASKED_AGAIN),
		title: "A chat opened again, since they asked again",
	},
	{
		id: "thread-long",
		Screen: thread(THREAD, LONG_THREAD),
		title: "A thread over two days: groups, tails and big emoji",
	},
	{
		id: "thread-read",
		Screen: thread({ ...THREAD, theirReadOrdinal: 8 }, LONG_THREAD, [], {
			elsewhere: { count: "3", spoken: "3 unread messages" },
			typing: true,
		}),
		title: "Read up to yesterday's last, sent after it, and they are typing",
	},
	{
		id: "thread-unseen",
		Screen: thread(THREAD, LONG_THREAD, [], { unseen: 3 }),
		title: "The pill, for 3 new messages further down",
	},
	{
		id: "thread-replies",
		Screen: thread(THREAD, REPLIES, [], {
			replyingTo: {
				text: "That sounds heavy to carry on your own.",
				title: "Replying to River",
			},
		}),
		title: "Replies and what they quote, and one being written",
	},
	{
		id: "thread-reactions",
		Screen: thread(THREAD, REACTED),
		title: "Reactions on both sides, on a big emoji, and two of the same",
	},
	{
		id: "thread-cant-react",
		Screen: thread(THREAD, REACTED, [], {
			connected: false,
			needs: "Needs a connection",
		}),
		title: "Without a connection: hold a message, and its reactions are greyed",
	},
	{
		id: "thread-away",
		Screen: thread(THREAD, LONG_THREAD, [], {
			part: { away: true, id: 1, startAt: LONG_THREAD[7]?.itemId },
		}),
		title: "Around an older message, with the way back to the newest",
	},
	{
		id: "thread-not-sent",
		Screen: thread(THREAD, MESSAGES, NOT_SENT),
		title:
			"Two messages the server refused, with the reasons, and one that waited a day",
	},
	{
		id: "thread-checked",
		Screen: thread(THREAD, CHECKED),
		title: "One message blocked by the check, with Edit, and one being checked",
	},
	{
		id: "thread-couldnt-check",
		Screen: thread(THREAD, COULDNT_CHECK),
		title: "A message and an edit that the check gave no answer on",
	},
	{
		id: "thread-editing",
		Screen: thread(THREAD, CHECKED, [], { editing: EDITED }, EDITING),
		title: "That blocked message in the field to edit, with a way out",
	},
	{
		id: "thread-edited",
		Screen: thread(THREAD, EDITED_ONES),
		title:
			"Edited ones on both sides, one being checked, one not sent, and two deleted",
	},
	{
		id: "thread-deleted",
		Screen: thread(THREAD, DELETED_ONES),
		title:
			"Deleted ones in groups on both sides, one Xolace removed, and a quote of one",
	},
	{
		id: "thread-crisis",
		Screen: thread(THREAD, IN_CRISIS),
		title: "The card with help lines, for someone in crisis",
	},
	{
		id: "thread-crisis-no-lines",
		Screen: thread(THREAD, IN_CRISIS_NO_LINES),
		title: "The same card where we know no lines for their country",
	},
	{
		id: "thread-crisis-guide",
		Screen: thread(THREAD, FOR_XOLACER),
		title: "The Xolacer's card: how to respond to a crisis",
	},
	{
		id: "thread-restricted",
		Screen: thread(
			{
				...THREAD,
				composer: { state: "restricted", until: at(-1, 9) },
			},
			LONG_THREAD
		),
		title: "A thread they can read but not send in, until tomorrow",
	},
	{
		id: "thread-restricted-draft",
		Screen: thread(
			{
				...THREAD,
				composer: { state: "restricted", until: at(-30, 23, 45) },
			},
			LONG_THREAD,
			[],
			{},
			{ ...NO_DRAFT, own: "I was going to say" }
		),
		title: "The same for a month, with a draft they had in it",
	},
	{
		id: "thread-locked",
		Screen: thread({ ...THREAD, composer: { state: "locked" } }, LONG_THREAD),
		title: "A thread that Xolace locked, for both of them",
	},
	{
		id: "thread-warning",
		Screen: thread(THREAD, WARNED),
		title: "The card for someone Xolace warned",
	},
	{
		id: "thread-report-acted",
		Screen: thread(THREAD, toldReporter("acted")),
		title: "The card for whoever reported: Xolace acted on it",
	},
	{
		id: "thread-report-reviewed",
		Screen: thread(THREAD, toldReporter("reviewed", false)),
		title: "The same where it didn't, and there is nothing more they can do",
	},
	{
		id: "thread-report-worry",
		Screen: thread(THREAD, toldReporter("worry")),
		title: "The same for a worry about someone's safety",
	},
	{
		id: "thread-resting",
		Screen: thread(RESTING, RESTED, LEFT_RESTING),
		title: "A chat that rests, with two messages it stopped",
	},
	{
		id: "thread-resting-offline",
		Screen: thread(RESTING, RESTED, LEFT_RESTING, {
			connected: false,
			connection: COPY.waitingForNetwork,
			needs: NEEDS_CONNECTION,
		}),
		title: "The same without a connection",
	},
	{
		id: "thread-picking-up",
		Screen: thread(RESTING, RESTED, [], { pickingUp: true }),
		title: "The same while it is being picked back up",
	},
	{
		id: "thread-seeker-limit",
		Screen: thread(RESTING, RESTED, [], {}, NO_DRAFT, {
			refused:
				"You have 3 chats open. When one of them rests or ends, you can pick this one back up.",
		}),
		title: "Refused: they have 3 chats open",
	},
	{
		id: "thread-needs-birth-date",
		Screen: thread(RESTING, RESTED, [], {}, NO_DRAFT, {
			refused: COPY.composer.needsBirthDate,
		}),
		title: "Refused: nobody knows when they were born",
	},
	{
		id: "thread-xolacer-full",
		Screen: thread(RESTING, RESTED, [], {}, NO_DRAFT, {
			refused:
				"They have as many chats open as they can right now. You can try again later.",
		}),
		title: "Refused: the other person has as many open as they can",
	},
	{
		id: "thread-ended",
		Screen: thread(
			{ ...THREAD, composer: { state: "ended" }, status: "closed" },
			ENDED,
			LEFT_RESTING
		),
		title: "A chat that ended",
	},
	{
		id: "thread-person-gone",
		Screen: thread({ ...THREAD, ...PERSON_GONE }, PERSON_GONE_ITEMS),
		title: "The other person deleted their account",
	},
	{
		id: "thread-ended-draft",
		Screen: thread(
			{ ...THREAD, composer: { state: "ended" }, status: "closed" },
			ENDED,
			[],
			{},
			{ ...NO_DRAFT, own: "I was going to say" }
		),
		title: "The same, with a draft they had in it",
	},
	{
		id: "thread-ended-empty",
		Screen: thread(
			{ ...THREAD, composer: { state: "ended" }, status: "closed" },
			ENDED_EMPTY,
			[],
			{},
			NO_DRAFT,
			{ empty: true }
		),
		title: "The same, where nobody had written anything",
	},
	{
		id: "thread-unknown-state",
		Screen: thread(
			{
				...THREAD,
				composer: {
					state: "later" as "locked",
					text: "A reason that only the server knows.",
				},
			},
			LONG_THREAD
		),
		title: "A state this build doesn't know: closed, in the server's words",
	},
	{
		id: "thread-xolacer",
		Screen: thread(THREAD, LONG_THREAD, [], {
			own: {
				archived: false,
				canBlock: true,
				muted: false,
				stops: ["rest", "end"],
			},
		}),
		title: "As its Xolacer: Block, Rest and End in the menu under the name",
	},
	{
		id: "thread-blocked",
		Screen: thread(
			{
				...THREAD,
				composer: { state: "ended" },
				status: "closed",
				youBlocked: true,
			},
			BLOCKED
		),
		title: "A chat in which they blocked the other person",
	},
	{
		id: "thread-cut-short",
		Screen: thread(
			THREAD,
			MESSAGES,
			[],
			{ connection: COPY.waitingForNetwork },
			NO_DRAFT,
			{ earlier: COPY.earlier.connect }
		),
		title: "Offline, with earlier messages that aren't on this phone",
	},
	{
		id: "thread-carried-over-empty",
		Screen: thread(THREAD, [], [], {}, NO_DRAFT, {
			earlier: COPY.earlier.gone,
		}),
		title: "A chat from the old chat, with nothing said here yet",
	},
	{
		id: "thread-carried-over",
		Screen: thread(THREAD, MESSAGES, [], {}, NO_DRAFT, {
			earlier: COPY.earlier.gone,
		}),
		title: "The same, once they have talked here",
	},
	{
		id: "thread-gone",
		Screen: thread(null),
		title: "A chat that isn't theirs to open",
	},
	{
		id: "thread-taken",
		Screen: thread(null, [], [], {}, NO_DRAFT, {
			left: "I was going to say",
		}),
		title: "A chat taken from them as they were writing in it",
	},
	{
		id: "thread-taken-nothing-unsent",
		Screen: thread(null, [], [], {}, NO_DRAFT, { left: "" }),
		title: "The same, with nothing unsent",
	},
];

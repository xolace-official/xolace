import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import { useConnected, useReach } from "@/lib/connection/use-connection";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useLocalNow } from "@/lib/day-clock";
import { useConversationTray } from "@/lib/notification-tray";
import { useChatGeneration, useChatsOpening } from "../cache/chat-store";
import {
	closedIn,
	connectionText,
	countOf,
	isAnnouncements,
	nameIn,
	readThrough,
	type Thread,
	threadState,
} from "../chat-model";
import { COPY } from "../copy";
import { openChatPolicy } from "../intro/use-intro";
import {
	changeDraft,
	deleteUnsent,
	draftIn,
	queueMessage,
	sendAgain,
	stayBelow,
	useEditingIn,
	useOutboxMessages,
	useReplyingIn,
	useSentEditsIn,
} from "../outbox/unsent";
import { pathsIn, reportHref } from "../paths";
import { serverTime } from "../server-clock";
import { useInFront } from "../use-in-front";
import { emailSupport } from "../use-support";
import { useTyping } from "../use-typing";
import { askSureWith } from "./ask-sure";
import { outgoingIn } from "./outgoing";
import { replyingTo } from "./quote";
import { saidTracker } from "./said";
import type { ThreadScreenData } from "./thread-data";
import type { Reach } from "./timeline/card-row";
import { useAnswer } from "./use-answer";
import { useArrivals } from "./use-arrivals";
import { useAsOf } from "./use-as-of";
import type { MountedList } from "./use-at-newest";
import { useEdits, withEdits } from "./use-edits";
import { isTaken, onItsWay, stillChecked, useGone } from "./use-gone";
import { useItems } from "./use-items";
import { useJump } from "./use-jump";
import { useLifecycle } from "./use-lifecycle";
import { useOpenLink } from "./use-open-link";
import { useOwn } from "./use-own";
import { useReact, withAsked } from "./use-react";
import { useReadMarks } from "./use-read-marks";
import { useSaid } from "./use-said";
import { useTellTyping } from "./use-tell-typing";

function urlFor({ how, number, word }: Reach): string {
	if (how === "call") {
		return `tel:${number}`;
	}
	// iOS takes the message after an `&`, where Android wants a `?`.
	const mark = Platform.OS === "ios" ? "&" : "?";
	return word ? `sms:${number}${mark}body=${word}` : `sms:${number}`;
}

/** Nobody types in what Xolace tells everyone. */
const typingIn = (live: Thread | undefined) =>
	live && !isAnnouncements(live) ? [live.conversationId] : [];

const closedNow = (thread: Thread | null | undefined) =>
	thread ? closedIn(thread) : undefined;

/** Why what came before isn't here. `whole`: what is shown goes back to the start of the chat. */
function earlierIn(
	thread: Thread | null | undefined,
	whole: boolean,
	cantReach: boolean
): string | undefined {
	if (whole) {
		return thread?.historyBeforeFlip ? COPY.earlier.gone : undefined;
	}
	return cantReach ? COPY.earlier.connect : undefined;
}

/**
 * `linkId` is whatever the link carried: the server says whether it is a conversation. `saved`:
 * only what this phone has, from an offline cold start (`saved/`). Nothing is asked of the server
 * then, even as it comes back, since nobody is signed in yet. `reopened`: they had it open there,
 * and it opens again by itself now that they are.
 */
export function useThread(
	linkId: string,
	{ covered = false, reopened = false, saved = false } = {}
): ThreadScreenData {
	const router = useRouter();
	const mine = useChatGeneration();
	const reach = useReach();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const offline = reach === "offline";
	const cantReach = saved || reach !== "reachable";
	const status = useQuery(api.chat.reads.status, saved ? "skip" : {});
	const minute = useQueryNow(MINUTE_MS);
	const answer = useAnswer(linkId, status?.live === true, minute);
	// `answer` is the last one, kept while chat is off, when the server refuses all the rest.
	const live = (status?.live && answer) || undefined;
	const conversationId = live?.conversationId;
	useConversationTray(conversationId, useInFront() && !covered);
	const { cached, empty, items, loading, loadOlder, shown, whole } = useItems(
		linkId,
		live
	);
	// With what they wrote here before: it comes from the phone too, and sooner.
	const opening = useChatsOpening();
	const asOfNow = useAsOf({ answer, copy: cached?.thread }, connected, minute);
	const thread = opening ? undefined : asOfNow;
	const outbox = useOutboxMessages();
	const writingIn = thread?.conversationId ?? "";
	const newest = shown?.[0]?.place;
	const outgoing = outgoingIn(outbox, thread?.conversationId, newest, shown);
	// biome-ignore lint/plugin/no-unreasoned-effect: writes to the outbox on this phone what the thread shows above each message in it.
	useEffect(() => {
		if (newest && outbox.size > 0) {
			stayBelow(mine, writingIn, newest);
		}
	}, [mine, newest, outbox, writingIn]);
	const [list, setList] = useState<MountedList>(null);
	const jump = useJump({
		connected: connected && !saved,
		conversationId,
		latest: { items: shown, outgoing, whole },
		list,
		loadOlder,
	});
	const { part, showing } = jump;
	// Another part is another list. Until that is on screen there is none: the last one, still here
	// for a moment, says nothing of where they are in this part.
	const [listOf, setListOf] = useState(part.id);
	if (listOf !== part.id) {
		setListOf(part.id);
		setList(null);
	}
	const sentEdits = useSentEditsIn(writingIn);
	const checking = items && stillChecked(items, outgoing, sentEdits);
	const left = useGone(linkId, thread, checking, reopened);
	const [said] = useState(saidTracker);
	const official = thread ? isAnnouncements(thread) : false;
	const { card, through, unseen } = useArrivals(
		{ items, loading, official, outgoing, sentEdits },
		list,
		part,
		said
	);
	useSaid(said, {
		connection: connectionText(reach),
		gone: isTaken(left, status),
		items,
		sentEdits,
		thread,
	});
	// A thread opens at the newest, so offline they have seen all this phone has of it.
	const last = readThrough(shown ?? []);
	const read = items || !cantReach ? through : last;
	useReadMarks(
		{
			card,
			conversationId: thread?.conversationId,
			itemId: read,
			ordinal: shown?.find(({ itemId }) => itemId === read)?.ordinal,
		},
		saved || !connected,
		covered
	);
	const typing = useTyping(typingIn(live));
	const typed = useTellTyping(conversationId);
	const openLink = useOpenLink(saved);
	const elsewhere = useQuery(
		api.chat.reads.badge,
		conversationId ? { except: conversationId } : "skip"
	);
	const now = useLocalNow();
	const {
		act,
		connected: canAct,
		holdRating,
		own,
	} = useOwn(thread, {
		covered,
		live: conversationId !== undefined,
		now: minute,
		saved,
		seen: read,
		sending: onItsWay(checking, outgoing, sentEdits),
	});
	const askSure = askSureWith(holdRating);

	const { asked, react } = useReact(thread?.conversationId, canAct);
	const { canAsk, deleteMessage, discardEdit, editMessage } = useEdits(
		thread?.conversationId,
		{ newest: shown, onScreen: showing.items },
		canAct,
		{ askSure, said }
	);
	const lifecycle = useLifecycle(thread, { act, askSure, canAsk });
	const editing = useEditingIn(writingIn);
	const replyTo = useReplyingIn(writingIn);
	const send: ThreadScreenData["actions"]["send"] = (text, to) => {
		if (thread) {
			jump.toNewest();
			queueMessage(mine, {
				...to,
				clientId: randomUUID(),
				conversationId: thread.conversationId,
				kind: thread.kind,
				queuedOffline: offline,
				text,
				writtenAt: Date.now(),
			});
		}
	};

	return {
		actions: {
			act: lifecycle.act,
			canAsk,
			changeDraft: (next) => changeDraft(mine, writingIn, next),
			copy: async (text) => {
				await setStringAsync(text);
				toast(COPY.notSent.copied);
			},
			deleteMessage,
			deleteNotSent: (id) => deleteUnsent(mine, id),
			discardEdit,
			draft: () => draftIn(writingIn),
			editMessage,
			emailSupport,
			goTo: jump.goTo,
			holdRating,
			loadNewer: jump.loadNewer,
			loadOlder: jump.loadOlder,
			openHelp: () => router.push(pathsIn(saved).help),
			openLink,
			openPolicy: openChatPolicy,
			pickUp: lifecycle.pickUp,
			reach: async (line) => {
				try {
					// No `canOpenURL` first: Android 11+ would refuse a line it can open.
					await Linking.openURL(urlFor(line));
				} catch {
					toast(COPY.card.cant[line.how]);
				}
			},
			react,
			reportMessage: (itemId) => {
				if (canAsk()) {
					router.push(reportHref({ conversationId: writingIn, itemId }));
				}
			},
			send,
			sendAgain: (id) => sendAgain(mine, id),
			setList,
			toNewest: jump.toNewest,
			typed,
		},
		state: {
			...threadState(
				status,
				thread,
				withEdits(withAsked(showing.items, asked, official), sentEdits, {
					closed: closedNow(thread),
					now: serverTime(minute),
				}),
				showing.outgoing,
				now,
				{
					earlier: earlierIn(thread, showing.whole, cantReach),
					empty: empty && outgoing.length === 0,
					hasNewer: showing.hasNewer,
					left,
					offline,
					refused: lifecycle.refused,
				}
			),
			connected: canAct,
			connection: connectionText(reach),
			editing,
			elsewhere: countOf(elsewhere?.unread ?? 0),
			finding: jump.finding,
			list,
			marked: jump.marked,
			minute,
			needs,
			own,
			part,
			pickingUp: lifecycle.pickingUp,
			replyingTo: replyingTo(
				replyTo,
				thread ? nameIn(thread, "later") : undefined,
				showing.items,
				shown
			),
			typing: conversationId !== undefined && typing.has(conversationId),
			unseen,
		},
	};
}

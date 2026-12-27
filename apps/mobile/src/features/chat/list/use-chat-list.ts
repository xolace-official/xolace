import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { toast } from "@/components/shared/toast";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useActs } from "../acts/use-acts";
import { useCachedInbox } from "../cache/chat-cache";
import { COPY } from "../copy";
import { openChatPolicy, useFirstVisit } from "../intro/use-intro";
import {
	useDraftsWhile,
	useOutboxMessages,
	useReadPointsKept,
} from "../outbox/unsent";
import { pathsIn } from "../paths";
import { requestsWaiting } from "../requests/requests-model";
import { serverTime } from "../thread/server-clock";
import { useTyping } from "../use-typing";
import type { ChatListScreenData } from "./chat-list-data";
import { chatListState } from "./list-model";

/** `saved`: only what this phone has, from an offline cold start (`saved/`). */
export function useChatList({ saved = false } = {}): ChatListScreenData {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status, saved ? "skip" : {});
	const paths = pathsIn(saved);
	const needs = useNeedsConnection();
	const whenLive = status?.live ? {} : "skip";
	const inbox = useQuery(api.chat.reads.inbox, whenLive);
	const xolacer = useQuery(api.xolacers.myProfile.standing, whenLive);
	const requests = useQuery(api.xolacers.requests.requests, whenLive);
	const archived = useQuery(api.chat.reads.archivedCount, whenLive)?.count;
	const { act, connected } = useActs(saved);
	const setActive = useMutation(api.xolacers.myProfile.setActive);
	const cached = useCachedInbox();
	const listed = inbox ?? cached;
	const { goOn, intro } = useFirstVisit(
		saved ? undefined : status,
		listed !== undefined
	);
	const open = (inbox ?? []).filter((row) => row.status === "open");
	const typing = useTyping(open.map((row) => row.conversationId));
	// Each minute: the times move on, and a mute runs out.
	const now = useQueryNow(MINUTE_MS);
	const unsent = {
		drafts: useDraftsWhile(useIsFocused()),
		outbox: useOutboxMessages(),
		reads: useReadPointsKept(),
	};
	return {
		actions: {
			act,
			continueIntro: goOn,
			editProfile: () => router.push("/xolacer-edit"),
			open: (conversationId) =>
				router.push({
					params: { conversationId },
					pathname: paths.thread,
				}),
			openArchived: () => router.push("/connect/archived"),
			openHelp: () => router.push(paths.help),
			openPolicy: openChatPolicy,
			openRequest: (requestId) =>
				router.push({
					params: { requestId },
					pathname: "/chat/request/[requestId]",
				}),
			openWhatsNew: () => router.push("/chat/whats-new"),
			seeProfile: () => {
				if (xolacer) {
					router.push({
						params: { profileId: xolacer.profileId },
						pathname: "/xolacer/[profileId]",
					});
				}
			},
			setPaused: async (paused) => {
				try {
					await setActive({ active: !paused });
				} catch {
					toast(COPY.settings.failed.title, {
						description: COPY.settings.failed.body,
						variant: "danger",
					});
				}
			},
			setUpProfile: () => router.push("/xolacer-setup"),
		},
		state: {
			...chatListState({
				inbox: listed,
				intro: saved ? undefined : intro,
				now: new Date(now),
				status,
				typing,
				unsent,
			}),
			archived,
			connected,
			connecting: needs !== undefined,
			needs,
			requests: requestsWaiting(requests?.incoming, serverTime(now)),
			saved,
			xolacer: xolacer ?? undefined,
		},
	};
}

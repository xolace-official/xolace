import { api } from "@xolace/backend/api";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useActs } from "../acts/use-acts";
import {
	useDraftsWhile,
	useOutboxMessages,
	useReadPointsKept,
} from "../outbox/unsent";
import { pathsIn } from "../paths";
import { chatListState } from "./list-model";

const PAGE = 30;

/** The archived chats. The phone keeps no copy of them (`stillKept`), so they need a connection. */
export function useArchived() {
	const router = useRouter();
	const paths = pathsIn(false);
	const status = useQuery(api.chat.reads.status, {});
	const page = usePaginatedQuery(
		api.chat.reads.archived,
		status?.live ? {} : "skip",
		{ initialNumItems: PAGE }
	);
	const { act, connected } = useActs();
	const connecting = useNeedsConnection() !== undefined;
	const now = useQueryNow(MINUTE_MS);
	const unsent = {
		drafts: useDraftsWhile(useIsFocused()),
		outbox: useOutboxMessages(),
		reads: useReadPointsKept(),
	};
	return {
		actions: {
			act,
			loadMore: () => {
				if (page.status === "CanLoadMore") {
					page.loadMore(PAGE);
				}
			},
			open: (conversationId: string) =>
				router.push({ params: { conversationId }, pathname: paths.thread }),
			openHelp: () => router.push(paths.help),
		},
		state: {
			...chatListState({
				archived: true,
				inbox: page.status === "LoadingFirstPage" ? undefined : page.results,
				now: new Date(now),
				status,
				unsent,
			}),
			connected,
			connecting,
		},
	};
}

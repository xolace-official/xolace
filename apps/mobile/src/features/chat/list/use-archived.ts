import { api } from "@xolace/backend/api";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useActs } from "../acts/use-acts";
import { isOn } from "../chat-model";
import {
	useDraftsWhile,
	useOutboxMessages,
	useReadPointsKept,
} from "../outbox/unsent";
import { pathsIn } from "../paths";
import { emailSupport } from "../use-support";
import { chatListState } from "./list-model";

const PAGE = 30;
/** More rows than fit on a screen, so that there is an end to scroll to for the next page. */
const ENOUGH = 20;

/** The archived chats. The phone keeps no copy of them (`stillKept`), so they need a connection. */
export function useArchived() {
	const router = useRouter();
	const paths = pathsIn(false);
	const status = useQuery(api.chat.reads.status, {});
	const {
		loadMore,
		results,
		status: loaded,
	} = usePaginatedQuery(api.chat.reads.archived, isOn(status) ? {} : "skip", {
		initialNumItems: PAGE,
	});
	const short = loaded === "CanLoadMore" && results.length < ENOUGH;
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server for the next page when chats have left those that are loaded.
	useEffect(() => {
		if (short) {
			loadMore(PAGE);
		}
	}, [loadMore, short]);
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
			emailSupport,
			loadMore: () => {
				if (loaded === "CanLoadMore") {
					loadMore(PAGE);
				}
			},
			open: (conversationId: string) =>
				router.push({ params: { conversationId }, pathname: paths.thread }),
			openHelp: () => router.push(paths.help),
		},
		state: {
			...chatListState({
				archived: true,
				// None on these pages isn't none at all.
				inbox:
					results.length === 0 && loaded !== "Exhausted" ? undefined : results,
				now: new Date(now),
				status,
				unsent,
			}),
			connected,
			connecting,
		},
	};
}

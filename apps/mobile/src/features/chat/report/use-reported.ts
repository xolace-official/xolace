import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useState } from "react";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { canBlockIn, closedIn, isDeleted, isOn, nameIn } from "../chat-model";
import type { ReportRoute } from "../paths";
import { useRequests } from "../requests/use-requests";
import { useItems } from "../thread/use-items";
import { placeOf, type Reported } from "./report-model";

/** Null: not theirs to open, or taken from them. Undefined until the server says. */
type Known = Reported | null | undefined;

function useInChat(conversationId: string | undefined): Known {
	const last = useStableQuery(
		api.chat.reads.thread,
		conversationId ? { conversationId } : "skip"
	);
	// Its last answer stays once it is skipped, and Chat v1 off would refuse to read its messages.
	const thread = conversationId ? last : undefined;
	const { empty } = useItems(conversationId ?? "", thread ?? undefined);
	if (!thread) {
		return thread;
	}
	const role = thread.role === "xolacer" ? "xolacer" : "seeker";
	return {
		blank: empty,
		blocked: !canBlockIn(thread),
		deleted: isDeleted(thread),
		isXolacer: role === "seeker",
		name: nameIn(thread, "later"),
		place: {
			ended: closedIn(thread)?.ended === true,
			in: "chat",
			role,
		},
		sees: "chat",
	};
}

function useAsker(requestId: string | undefined): Known {
	const requests = useRequests(requestId !== undefined);
	if (!requests) {
		return;
	}
	const asker = requests.incoming.find((one) => one.requestId === requestId);
	return asker
		? {
				isXolacer: false,
				name: asker.name,
				place: { in: "request" },
				sees: "person",
			}
		: null;
}

function useOnPage(xolacerProfileId: string | undefined): Known {
	const now = useQueryNow(MINUTE_MS);
	const page = useStableQuery(
		api.xolacers.roster.profile,
		xolacerProfileId ? { now, xolacerProfileId } : "skip"
	);
	if (!page || page.isSelf) {
		return page && null;
	}
	return {
		isXolacer: true,
		name: page.displayName,
		place: placeOf(page),
		sees: "page",
	};
}

/**
 * Who the sheet is about. A request that lapses, a page that goes, or a chat that is taken, under
 * them can still be reported, as the server has it: after a block it keeps what they read, and it
 * refuses a chat that went another way.
 */
export function useReported(route: ReportRoute): Known {
	const live = isOn(useQuery(api.chat.reads.status, {}));
	const { conversationId, requestId, xolacerProfileId } = live ? route : {};
	const inChat = useInChat(conversationId);
	const asker = useAsker(conversationId ? undefined : requestId);
	const onPage = useOnPage(
		conversationId || requestId ? undefined : xolacerProfileId
	);
	const [held, setHeld] = useState<Reported | undefined>(undefined);
	const before = requestId ? asker : onPage;
	const met = conversationId ? inChat : before;
	// The last they saw, not the first: the chat may have filled since the sheet opened.
	const latest = met && conversationId ? { ...met, taken: true } : met;
	if (latest && JSON.stringify(latest) !== JSON.stringify(held)) {
		setHeld(latest);
	}
	if (live === false) {
		return null;
	}
	return met ?? held ?? met;
}

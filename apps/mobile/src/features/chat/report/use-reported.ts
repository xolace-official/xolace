import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useState } from "react";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import type { Page } from "../asking/ask-model";
import { canBlockIn, closedOf, nameOf } from "../chat-model";
import type { ReportRoute } from "../paths";
import { useRequests } from "../requests/use-requests";
import { useItems } from "../thread/use-items";
import type { Place, Reported } from "./report-model";

/** Null: not theirs to open, or taken from them. Undefined until the server says. */
type Known = Reported | null | undefined;

function useInChat(conversationId: string | undefined): Known {
	const thread = useStableQuery(
		api.chat.reads.thread,
		conversationId ? { conversationId } : "skip"
	);
	const { empty } = useItems(conversationId ?? "", thread ?? undefined);
	if (!thread) {
		return thread;
	}
	const role = thread.role === "xolacer" ? "xolacer" : "seeker";
	return {
		blank: empty,
		blocked: !canBlockIn(thread),
		isXolacer: role === "seeker",
		name: nameOf(thread),
		place: {
			ended: closedOf(thread.composer)?.ended === true,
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

/** From their page a block ends the chat the two have, so it says what that does. */
export const placeOf = ({ conversation, conversationId }: Page): Place =>
	conversationId
		? { ended: conversation?.status === "closed", in: "chat", role: "seeker" }
		: { in: "page" };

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
 * Who the sheet is about. A request that lapses, or a page that goes, under them can still be
 * reported, as the server has it; a chat that was taken from them can't.
 */
export function useReported(route: ReportRoute): Known {
	const live = useQuery(api.chat.reads.status, {})?.live;
	const { conversationId, requestId, xolacerProfileId } = live ? route : {};
	const inChat = useInChat(conversationId);
	const asker = useAsker(conversationId ? undefined : requestId);
	const onPage = useOnPage(
		conversationId || requestId ? undefined : xolacerProfileId
	);
	const met = requestId ? asker : onPage;
	const [held, setHeld] = useState<Reported | undefined>(undefined);
	if (met && !held) {
		setHeld(met);
	}
	if (live === false) {
		return null;
	}
	if (conversationId) {
		return inChat;
	}
	return met ?? held ?? met;
}

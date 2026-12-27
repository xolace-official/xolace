import { api } from "@xolace/backend/api";
import { type ReactMutation, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import { useConnected } from "@/lib/connection/use-connection";
import {
	ownerOf,
	useChatGeneration,
	useChatsOpening,
} from "../cache/chat-store";
import { CHAT_V1_MOUNTED } from "../mounted";
import { isNotItsFault, LOOK_AGAIN_MS } from "./after-refusal";
import {
	dropRead,
	keepRead,
	type ReadPoint,
	readPointsNow,
	useReadPointsKept,
} from "./unsent";

/** Given to Convex, which goes on with one after its host unmounts. */
const leaving = new WeakSet<ReadPoint>();

/** Tells the server how far they have read, once it can be told. One it refuses is let go. */
export function useReadPoints() {
	const mine = useChatGeneration();
	const markRead = useMutation(api.chat.reads.markRead);
	const live = useQuery(
		api.chat.reads.status,
		CHAT_V1_MOUNTED ? {} : "skip"
	)?.live;
	const connected = useConnected();
	const opening = useChatsOpening();
	const points = useReadPointsKept();
	const [pause, setPause] = useState(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server what has been read on this phone.
	useEffect(() => {
		if (pause) {
			const timer = setTimeout(() => setPause(false), LOOK_AGAIN_MS);
			return () => clearTimeout(timer);
		}
		if (!(live && connected) || opening) {
			return;
		}
		const tellOne = async (point: ReadPoint) => {
			if (await mustWait(point, mine, markRead)) {
				setPause(true);
			}
		};
		for (const point of points.values()) {
			if (!leaving.has(point)) {
				tellOne(point);
			}
		}
	}, [connected, live, markRead, mine, opening, pause, points]);
}

/** Tells the server of one. True if it must wait before the next: the server can't take any now. */
async function mustWait(
	point: ReadPoint,
	mine: number,
	markRead: ReactMutation<typeof api.chat.reads.markRead>
): Promise<boolean> {
	const clerkUserId = ownerOf(mine);
	if (!clerkUserId) {
		// As in the outbox: someone else has signed in since.
		return false;
	}
	leaving.add(point);
	try {
		await markRead({
			clerkUserId,
			conversationId: point.conversationId,
			queued: point.queued,
			throughItemId: point.itemId,
		});
	} catch (error) {
		// Without a reason it may well take the same one later.
		if (isNotItsFault(error) || !(error instanceof ConvexError)) {
			// Unless they have marked the chat unread since, or read further.
			if (readPointsNow().get(point.conversationId) === point) {
				keepRead(mine, { ...point, queued: true });
			}
			return true;
		}
	}
	dropRead(mine, point);
	return false;
}

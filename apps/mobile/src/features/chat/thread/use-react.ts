import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { Thread } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { countsWith } from "./counts";

type ItemId = TimelineItem["itemId"];
/** Reactions the server hasn't answered for, by their message. Null is one taken off. */
type Asked = ReadonlyMap<ItemId, { emoji: string | null }>;

const NONE: Asked = new Map();

/**
 * Puts my reaction on a message, or takes it off, and shows it from the tap. It is kept here, not
 * in Convex's answers, because the phone saves those: a reaction that never reached the server
 * would then be on the message the next time the app opens with no signal.
 */
export function useReact(
	conversationId: Thread["conversationId"] | undefined,
	connected: boolean
) {
	const mine = useChatGeneration();
	const ask = useMutation(api.chat.messages.react);
	const [asked, setAsked] = useState(NONE);
	const react = async (itemId: ItemId, emoji: string | null) => {
		const clerkUserId = ownerOf(mine);
		if (!(clerkUserId && conversationId)) {
			return;
		}
		if (!connected) {
			toast(NEEDS_CONNECTION);
			return;
		}
		const one = { emoji };
		setAsked((all) => new Map(all).set(itemId, one));
		try {
			await ask({ clerkUserId, conversationId, emoji, itemId });
		} catch (error) {
			toast(COPY.settings.failed.title, {
				// A code is the server's no, which a better connection wouldn't change.
				description: convexErrorCode(error)
					? undefined
					: COPY.settings.failed.body,
				variant: "danger",
			});
		}
		// By now the server's answer has reached the timeline too. A later one of mine stays.
		setAsked((all) =>
			all.get(itemId) === one
				? new Map([...all].filter(([id]) => id !== itemId))
				: all
		);
	};
	return { asked, react };
}

/**
 * The same items, with my reactions as I last left them. `counted`: they are announcements, which
 * have how many reacted, not each reaction.
 */
export function withAsked<Items extends TimelineItem[] | undefined>(
	items: Items,
	asked: Asked,
	counted: boolean
): Items {
	if (!items || asked.size === 0) {
		return items;
	}
	return items.map((item) => {
		const change = asked.get(item.itemId);
		if (!change) {
			return item;
		}
		const { emoji } = change;
		if (counted) {
			return { ...item, counts: countsWith(item.counts, emoji) };
		}
		const reactions = [...(item.reactions ?? [])];
		// The server keeps the place of the last one too, so nothing moves when it answers.
		const last = reactions.findIndex((one) => one.mine);
		const at = last < 0 ? reactions.length : last;
		reactions.splice(at, 1, ...(emoji === null ? [] : [{ emoji, mine: true }]));
		return { ...item, reactions };
	}) as Items;
}

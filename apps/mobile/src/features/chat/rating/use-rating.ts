import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { useAction, useQuery } from "convex/react";
import { useNavigation, useRouter } from "expo-router";
import { type RefObject, useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { useConnected } from "@/lib/connection/use-connection";
import {
	NEEDS_CONNECTION,
	useNeedsConnection,
} from "@/lib/connection/use-needs-connection";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { isOn, nameOf } from "../chat-model";
import { leave } from "../leave";
import { RATING } from "./copy";
import type { RatingScreenData } from "./rating-data";
import { useMyRating } from "./use-my-rating";

/** A second one waiting for the sheet to be in front would go back twice, and close the chat too. */
function leaveOnce(
	leaving: RefObject<boolean>,
	navigation: Parameters<typeof onceInFront>[0],
	router: Parameters<typeof leave>[0]
) {
	if (!leaving.current) {
		leaving.current = true;
		onceInFront(navigation, () => leave(router));
	}
}

/**
 * The seeker's rating of a chat's Xolacer, to give or to change. One that rose by itself makes way
 * for a crisis card, which can come late, for a message that was sent before its check was done.
 */
export function useRating(
	linkId: string,
	{ roseItself = false } = {}
): RatingScreenData {
	const router = useRouter();
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const live = isOn(useQuery(api.chat.reads.status, {}));
	const thread = useStableQuery(
		api.chat.reads.thread,
		live ? { conversationId: linkId } : "skip"
	);
	const given = useMyRating(live ? linkId : undefined);
	const rateNow = useAction(api.xolacers.ratings.rateNow);
	const [choice, setChoice] = useState<number | undefined>(undefined);
	/** Held as it was, for the answer comes before the sheet has gone. */
	const [sending, setSending] = useState<{ changes: boolean } | null>(null);
	/** From the first tap: a second can come before the button has drawn that one. */
	const busy = useRef(false);
	const [refused, setRefused] = useState(false);

	const leaving = useRef(false);

	const makesWay = roseItself && given?.cardCame === true;
	// biome-ignore lint/plugin/no-unreasoned-effect: closes the native sheet for a card the server put in the chat beneath it.
	useEffect(() => {
		if (makesWay) {
			leaveOnce(leaving, navigation, router);
		}
	}, [makesWay, navigation, router]);

	const stars = choice ?? given?.rating;
	const changes = sending?.changes ?? given?.rating !== undefined;

	const close = () => {
		// A second tap comes while the sheet is on its way out.
		if (navigation.isFocused()) {
			leave(router);
		}
	};

	const settled = () => {
		busy.current = false;
		setSending(null);
	};

	const sent = () => {
		if (ownerOf(mine) === null) {
			// A ban came before the answer. Once it is lifted the stars are there again, to use.
			settled();
		} else {
			// Something may have opened over the sheet, which has nothing left to ask once they are back.
			leaveOnce(leaving, navigation, router);
			toast(changes ? RATING.updated : RATING.sent);
		}
	};

	const send = async () => {
		const clerkUserId = ownerOf(mine);
		if (!(clerkUserId && thread && stars) || busy.current) {
			return;
		}
		if (!connected) {
			toast(NEEDS_CONNECTION);
			return;
		}
		busy.current = true;
		setSending({ changes });
		const { conversationId } = thread;
		try {
			await rateNow({ clerkUserId, conversationId, rating: stars });
			sent();
		} catch (error) {
			settled();
			if (convexErrorCode(error) === ERROR_CODES.chatNotRateable) {
				setRefused(true);
			} else if (ownerOf(mine) !== null) {
				toast(RATING.failed.title, {
					description: RATING.failed.body,
					variant: "danger",
				});
			}
		}
	};

	const gone =
		refused ||
		live === false ||
		thread === null ||
		(!sending && given === null);
	const ready = thread && (given || sending);
	return {
		actions: { choose: setChoice, close, send },
		state:
			ready && !gone
				? {
						avatarUrl: thread.counterpart?.avatarUrl,
						changes,
						name: nameOf(thread),
						needs,
						phase: "ready",
						sending: sending !== null,
						stars,
					}
				: { phase: gone ? "gone" : "loading" },
	};
}

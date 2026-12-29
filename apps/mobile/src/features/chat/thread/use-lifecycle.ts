import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useNavigation } from "expo-router";
import { useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { askAge, onceInFront } from "@/lib/age-ask";
import { announce } from "@/lib/announce";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { convexErrorCode } from "@/lib/convex-error-code";
import { type Act, isDanger } from "../acts/acts";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { closedOf, nameOf, type Thread } from "../chat-model";
import { COPY } from "../copy";
import type { AskSure } from "./ask-sure";

const { needsBirthDate } = COPY.composer;

/** The server's own words for its no, but for the age rule, which comes without any. */
function saidIn(error: unknown): string | undefined {
	const code = convexErrorCode(error);
	if (code === "age_required") {
		return needsBirthDate;
	}
	if (code === "age_restricted") {
		return COPY.requests.failed.adultsOnly;
	}
	if (!(error instanceof ConvexError)) {
		return;
	}
	const { message } = error.data as { message?: unknown };
	return typeof message === "string" ? message : undefined;
}

/** The reason, once the birth date it asked for has been given. */
function useStillRefused(refused: string | null): string | undefined {
	const now = useQueryNow(HOUR_MS);
	const age = useQuery(
		api.age.declarations.status,
		refused === needsBirthDate ? { now } : "skip"
	)?.status;
	if (age === undefined || age === "unknown") {
		return refused ?? undefined;
	}
	return age === "13_17" || age === "under_13"
		? COPY.requests.failed.adultsOnly
		: undefined;
}

/**
 * The chat resting, ending and coming back while they have it open. `act` asks before it ends one
 * or blocks someone, and does the rest of the menu as it is. `canAsk` says what is missing without a connection.
 */
export function useLifecycle(
	thread: Thread | null | undefined,
	{
		act,
		askSure,
		canAsk,
	}: {
		act: (act: Act) => Promise<void>;
		askSure: AskSure;
		canAsk: () => boolean;
	}
) {
	const mine = useChatGeneration();
	const navigation = useNavigation();
	const ask = useMutation(api.xolacers.lifecycle.pickBackUp);
	const [pickingUp, setPickingUp] = useState(false);
	/** From the first tap: a second can come before the button has drawn that one. */
	const busy = useRef(false);
	const [refused, setRefused] = useState<string | null>(null);
	const stillRefused = useStillRefused(refused);
	const state = thread?.composer.state;
	if (refused !== null && state !== ERROR_CODES.chatResting) {
		// What it was refused for is over: they can write, or the chat has ended.
		setRefused(null);
	}

	const notPickedUp = (error: unknown) => {
		const why = saidIn(error);
		if (why !== undefined) {
			setRefused(why);
		}
		// They may be on another screen by now, which this says nothing about.
		if (!navigation.isFocused()) {
			return;
		}
		if (why === undefined) {
			toast(COPY.composer.notYet, {
				description:
					error instanceof ConvexError ? undefined : COPY.settings.failed.body,
				variant: "danger",
			});
		} else if (why === needsBirthDate) {
			askAge({
				error,
				retry: () => onceInFront(navigation, pickUp),
				surface: "xolacer_chat",
			});
		} else {
			announce(`${COPY.composer.notYet}. ${why}`);
		}
	};

	const pickUp = async () => {
		const clerkUserId = ownerOf(mine);
		if (!(clerkUserId && thread) || busy.current || !canAsk()) {
			return;
		}
		busy.current = true;
		setPickingUp(true);
		try {
			await ask({ clerkUserId, conversationId: thread.conversationId });
			setRefused(null);
		} catch (error) {
			if (ownerOf(mine) !== null) {
				notPickedUp(error);
			}
		}
		busy.current = false;
		setPickingUp(false);
	};

	/** From the answer until the server has it, so that a second tap asks nothing. */
	const doing = useRef<Act | null>(null);
	const question = (chat: Thread) => {
		const { composer, role } = chat;
		const name = nameOf(chat);
		const ended = closedOf(composer)?.ended === true;
		const isXolacer = role === "xolacer";
		const does = COPY.block.body(name, {
			ended,
			role: isXolacer ? "xolacer" : "seeker",
		});
		return {
			block: {
				...COPY.block,
				body: isXolacer && !ended ? `${does} ${COPY.block.orEnd}` : does,
				title: COPY.block.title(name),
			},
			end: { ...COPY.end, body: COPY.end.body(name) },
		};
	};
	const sure = async (what: "block" | "end") => {
		// Again: the connection can go while they think.
		if (doing.current !== null || !canAsk()) {
			return;
		}
		doing.current = what;
		await act(what);
		doing.current = null;
	};

	return {
		act: async (what: Act) => {
			if (!isDanger(what)) {
				await act(what);
				return;
			}
			if (!thread || doing.current !== null || !canAsk()) {
				return;
			}
			askSure(question(thread)[what], () => sure(what));
		},
		pickingUp,
		pickUp,
		refused: stillRefused,
	};
}

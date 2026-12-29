import { api } from "@xolace/backend/api";
import { useMutation, useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import { PRIVACY_POLICY } from "@/components/shared/legal-content";
import {
	useCantReachXolace,
	useConnected,
} from "@/lib/connection/use-connection";
import { trackChat } from "../analytics";
import {
	ownerOf,
	useChatGeneration,
	useChatsOpening,
} from "../cache/chat-store";
import { isOn, type Status } from "../chat-model";
import type { ChatListInput } from "../list/list-model";
import { keepIntroSeen, useIntroSeen } from "../outbox/unsent";

/** The chat policy is part of the privacy policy, which changes as chat goes live (#1329). */
export const openChatPolicy = () => {
	openBrowserAsync(PRIVACY_POLICY.fullUrl).catch(() => undefined);
};

type Answer = FunctionReturnType<typeof api.chat.settings.intro>;

const INTRO = { intro: { args: {}, query: api.chat.settings.intro } };
const NONE = {};

/** Handed back as an Error when it fails, not thrown: the intro must not take the chats down. */
const useAnswer = (status: Status | undefined): Answer | Error | undefined =>
	useQueries(status?.live ? INTRO : NONE).intro;

/** A dead connection can take Convex a minute to notice, and they may have chats to read. */
const ANSWERS_WITHIN_MS = 4000;

/** It has been so for longer than an answer takes. */
function useOverdue(waiting: boolean): boolean {
	const [overdue, setOverdue] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer ends the wait, since nothing says that no answer will come.
	useEffect(() => {
		if (!waiting) {
			return;
		}
		const timer = setTimeout(() => setOverdue(true), ANSWERS_WITHIN_MS);
		return () => {
			clearTimeout(timer);
			setOverdue(false);
		};
	}, [waiting]);
	return overdue;
}

/**
 * The intro before the list: once a person, not once a phone, so the server says. Continue holds
 * on this phone at once, whether or not the server can be told, and it hears when it can be.
 * Where it can't be asked, or doesn't answer, nothing stands between them and the chats on this
 * phone. Once let in to those they stay in: the intro never takes the place of a list in use, and
 * comes the next time the app starts.
 */
export function useFirstVisit(
	status: Status | undefined,
	/** There are chats to show, from the server or this phone. */
	hasList: boolean
): {
	goOn: () => void;
	intro: ChatListInput["intro"];
} {
	const mine = useChatGeneration();
	const posthog = usePostHog();
	const asked = useAnswer(status);
	const failed = asked instanceof Error;
	const answer = failed ? undefined : asked;
	const tell = useMutation(api.chat.settings.introSeen);
	const seen = useIntroSeen();
	const opening = useChatsOpening();
	const connected = useConnected();
	const cantAsk = useCantReachXolace();
	const told = answer?.seen;
	const [letIn, setLetIn] = useState(false);
	// From when there are chats to show: the ones that only just arrived leave time for the answer.
	const waiting =
		hasList && !(asked || seen || cantAsk) && status?.live !== false;
	const overdue = useOverdue(waiting);
	const intro = letIn
		? undefined
		: introOf(answer, {
				opening,
				seen,
				waits: !(cantAsk || failed || overdue),
			});
	if (hasList && !(intro || letIn)) {
		setLetIn(true);
	}

	// biome-ignore lint/plugin/no-unreasoned-effect: keeps this phone and the server agreed on whether they have seen the intro.
	useEffect(() => {
		if (told) {
			keepIntroSeen(mine);
			return;
		}
		const clerkUserId = ownerOf(mine);
		if (told === false && seen && connected && clerkUserId) {
			// One that fails goes again with the next connection, or the next visit.
			tell({ clerkUserId }).catch(() => undefined);
		}
	}, [connected, mine, seen, tell, told]);

	return {
		goOn: () => {
			// Whatever can be kept of it, nobody stays on the intro.
			setLetIn(true);
			if (keepIntroSeen(mine)) {
				trackChat(posthog, "chat_intro_continued", {});
			}
		},
		intro,
	};
}

function introOf(
	answer: Answer | undefined,
	{
		opening,
		seen,
		waits,
	}: {
		/** What this phone kept is still being read, so `seen` may be to come. */
		opening: boolean;
		seen: boolean;
		/** The server may still answer. */
		waits: boolean;
	}
): ChatListInput["intro"] {
	if (seen || answer?.seen) {
		return;
	}
	if (opening) {
		return { phase: "loading" };
	}
	if (answer) {
		return { hadOldChats: answer.hadOldChats, phase: "intro" };
	}
	return waits ? { phase: "loading" } : undefined;
}

/** The same page, opened again from the list's menu: it marks nothing. None while chat is off. */
export function useWhatsNew() {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status, {});
	const answer = useAnswer(status);
	if (isOn(status) === false) {
		return;
	}
	return {
		hadOldChats: !(answer instanceof Error) && answer?.hadOldChats === true,
		onContinue: () => {
			if (router.canGoBack()) {
				router.back();
			} else {
				router.dismissTo("/connect");
			}
		},
		onPolicy: openChatPolicy,
	};
}

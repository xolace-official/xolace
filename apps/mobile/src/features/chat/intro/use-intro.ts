import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { usePostHog } from "posthog-react-native";
import { useEffect } from "react";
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
import type { Status } from "../chat-model";
import type { ChatListInput } from "../list/list-model";
import { keepIntroSeen, useIntroSeen } from "../outbox/unsent";

/** The chat policy is part of the privacy policy, which changes as chat goes live (#1329). */
export const openChatPolicy = () => {
	openBrowserAsync(PRIVACY_POLICY.fullUrl).catch(() => undefined);
};

const useAnswer = (status: Status | undefined) =>
	useQuery(api.chat.settings.intro, status?.live ? {} : "skip");

/**
 * The intro before the list: once a person, not once a phone, so the server says. Continue holds
 * on this phone at once, whether or not the server can be told, and it hears when it can be.
 * Where it can't be asked, nothing stands between them and the chats on this phone.
 */
export function useFirstVisit(status: Status | undefined): {
	goOn: () => void;
	intro: ChatListInput["intro"];
} {
	const mine = useChatGeneration();
	const posthog = usePostHog();
	const answer = useAnswer(status);
	const tell = useMutation(api.chat.settings.introSeen);
	const seen = useIntroSeen();
	const opening = useChatsOpening();
	const connected = useConnected();
	const cantAsk = useCantReachXolace();
	const told = answer?.seen;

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
			if (keepIntroSeen(mine)) {
				trackChat(posthog, "chat_intro_continued", {});
			}
		},
		intro: introOf(answer, { opening, seen, waits: !cantAsk }),
	};
}

function introOf(
	answer: ReturnType<typeof useAnswer>,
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

/** The same page, opened again from the list's menu: it marks nothing. */
export function useWhatsNew() {
	const router = useRouter();
	const answer = useAnswer(useQuery(api.chat.reads.status, {}));
	return {
		hadOldChats: answer?.hadOldChats ?? false,
		onContinue: () => router.back(),
		onPolicy: openChatPolicy,
	};
}

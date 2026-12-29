import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { type Href, useNavigation, useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import { onceInFront } from "@/lib/age-ask";
import { announce } from "@/lib/announce";
import { useConnected } from "@/lib/connection/use-connection";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { rosterHref, xolacerHref } from "@/lib/xolacer-paths";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { isOn } from "../chat-model";
import { leave } from "../leave";
import { useRequests } from "../requests/use-requests";
import type { WaitingScreenData } from "./waiting-data";
import { rowOf, type StripRow, sheetOf } from "./waiting-model";

/** An answer as they opened it: it stays while they read, though it leaves the strip meanwhile. */
function useRow(current: StripRow | undefined): StripRow | undefined {
	const [answer, setAnswer] = useState<StripRow | undefined>(undefined);
	const now = current?.kind === "waiting" ? undefined : (current ?? answer);
	if (now?.kind !== answer?.kind) {
		setAnswer(now);
	}
	return current ?? now;
}

/**
 * The requests whose answer a sheet has read out, until the chats beneath it hear of them too
 * (`use-strip.ts`): they say it only if nobody has.
 */
export const readOut = new Set<string>();

/** Tells a screen reader that the request they are reading about was answered, or ran out. */
function useAnswerSaid(row: StripRow | undefined) {
	const focused = useIsFocused();
	const heard = useRef(row?.kind);
	const { id, kind, title } = row ?? {};
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that what it was reading has changed.
	useEffect(() => {
		if (!(focused && kind) || heard.current === kind) {
			return;
		}
		const first = heard.current === undefined;
		heard.current = kind;
		if (title && !first && kind !== "waiting") {
			announce(title, { queue: true });
			if (id) {
				readOut.add(id);
			}
		}
	}, [focused, id, kind, title]);
}

/** What happens next with a request they sent, or what became of it, over their chats. */
export function useWaiting(requestId: string): WaitingScreenData {
	const router = useRouter();
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const live = isOn(useQuery(api.chat.reads.status, {}));
	const requests = useRequests(live);
	const seen = useMutation(api.xolacers.requests.answerSeen);
	const row = useRow(
		requests && rowOf(requests, requestId, requests.now, needs)
	);
	useAnswerSaid(row);
	const gone = live === false || (requests?.fresh === true && !row);

	const close = () => {
		// A second tap comes while the sheet is on its way out.
		if (navigation.isFocused()) {
			leave(router);
		}
	};
	// biome-ignore lint/plugin/no-unreasoned-effect: closes the native sheet once nothing is left to say: they accepted, and the chat is in the list.
	useEffect(() => {
		if (gone) {
			onceInFront(navigation, () => leave(router));
		}
	}, [gone, navigation, router]);

	/** Where they chose to go on to: from the chats, once the sheet has gone. */
	const next = useRef<Href | undefined>(undefined);
	const leaves = useRef<() => void>(() => undefined);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps what to do as the sheet goes, which is after its last render.
	useEffect(() => {
		leaves.current = () => {
			const clerkUserId = ownerOf(mine);
			if (row && row.kind !== "waiting" && connected && clerkUserId) {
				// Not told, it stays in the strip, for a day at most.
				seen({ clerkUserId, requestId: row.id }).catch(() => undefined);
			}
			if (next.current && clerkUserId) {
				router.push(next.current);
			}
		};
	}, [connected, mine, router, row, seen]);
	// biome-ignore lint/plugin/no-unreasoned-effect: the sheet goes in several ways, a swipe among them: only its unmount hears of each.
	useEffect(() => () => leaves.current(), []);

	const go = (href: Href) => {
		next.current = href;
		close();
	};
	return {
		actions: {
			close,
			findOthers: () => go(rosterHref()),
			seePage: () => {
				if (row) {
					go(xolacerHref({ profileId: row.profileId }));
				}
			},
		},
		state: row
			? {
					phase: "ready",
					row,
					says: sheetOf(row, requests?.outgoing.length ?? 0),
				}
			: { phase: "loading" },
	};
}

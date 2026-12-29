import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { useAccountFlag } from "@/store/use-account-flag";
import { reportHref } from "../paths";
import { emailSupport } from "../use-support";
import { type Footer, type Page, staying } from "./ask-model";
import { ASKING } from "./copy";
import { pageView } from "./page-model";
import { useAsk } from "./use-ask";
import { useBlock } from "./use-block";
import { type ReadPage, useReadPage } from "./use-page";
import { type Kept, keptIn } from "./use-sheet";
import type { XolacerScreenData } from "./xolacer-data";

export interface XolacerRoute extends Kept {
	profileId: string;
}

/** Nothing of a request they have just sent, which has a toast. */
function sayingOf(footer: Footer | undefined): string | undefined {
	if (footer?.kind === "refused") {
		return `${footer.title}. ${footer.body}`;
	}
	return footer?.kind === "chat" ? ASKING.footer.open : undefined;
}

/**
 * Tells a screen reader when the answer changes under them, as they read. Once they are back, if
 * something is over the page: Android can't queue it, so it would cut off a line read out in Help.
 */
function useSaid(footer: Footer | undefined, connecting: boolean) {
	const focused = useIsFocused();
	const kind = footer?.kind;
	const last = useRef(kind);
	const says = sayingOf(footer);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that this Xolacer can no longer be asked, or has accepted.
	useEffect(() => {
		if (connecting || !focused || last.current === kind) {
			return;
		}
		const first = last.current === undefined;
		last.current = kind;
		if (says && !first) {
			announce(says, { queue: true });
		}
	}, [connecting, focused, kind, says]);
}

/** A Xolacer's page, with the one thing they can do on it. */
export function useXolacer({
	profileId,
	...kept
}: XolacerRoute): XolacerScreenData {
	const router = useRouter();
	const id = profileId as Page["xolacerProfileId"];
	const read = useReadPage(id);
	const { askToBlock, blocked } =
		useBlock<Extract<ReadPage, { phase: "ready" }>>();
	const page = blocked ?? (read.phase === "ready" ? read : undefined);
	// A ban takes the place of all of chat, whatever was on its way.
	const ready = read.phase === "banned" ? undefined : page;
	useSaid(ready?.footer, ready?.needs !== undefined);
	const { ask, sending, sheet } = useAsk({
		name: ready?.page.displayName,
		profileId: id,
		stepId: kept.stepId,
	});
	const [primerSeen] = useAccountFlag("askPrimerSeen");
	return {
		actions: {
			ask: () => {
				if (blocked) {
					return;
				}
				if (primerSeen) {
					ask();
				} else if (sheet.inFront()) {
					router.push({
						params: { profileId, ...keptIn(kept) },
						pathname: "/xolacers/primer",
					});
				}
			},
			block: () => {
				if (ready && !(blocked || sending)) {
					askToBlock(ready, () => sheet.take("others", kept));
				}
			},
			close: sheet.close,
			edit: () => router.push("/xolacer-edit"),
			emailSupport,
			openChat: () => {
				if (ready?.footer.kind !== "chat") {
					return;
				}
				const { conversationId } = ready.footer;
				sheet.replaceWith(
					conversationId
						? {
								params: { conversationId },
								pathname: "/chat/[conversationId]",
							}
						: "/connect"
				);
			},
			openHelp: sheet.openHelp,
			report: () => {
				if (sheet.inFront()) {
					router.push(reportHref({ xolacerProfileId: id, ...keptIn(kept) }));
				}
			},
			take: (way) => sheet.take(way, kept),
		},
		state: ready
			? {
					blocking: blocked !== undefined,
					footer:
						kept.writing && ready.footer.kind === "refused"
							? staying(ready.footer)
							: ready.footer,
					needs: ready.needs,
					phase: "ready",
					sending,
					view: pageView(ready.page, {
						now: Date.now(),
						offline: ready.needs !== undefined,
					}),
				}
			: (read as Exclude<ReadPage, { phase: "ready" }>),
	};
}

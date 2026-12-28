import { useRouter } from "expo-router";
import { useAppStore } from "@/store/store";
import type { Page } from "./ask-model";
import { pageView } from "./page-model";
import { useAsk } from "./use-ask";
import { useReadPage } from "./use-page";
import type { XolacerScreenData } from "./xolacer-data";

export interface XolacerRoute {
	profileId: string;
	stepId?: string;
}

/** A Xolacer's page, with the one thing they can do on it. */
export function useXolacer({
	profileId,
	stepId,
}: XolacerRoute): XolacerScreenData {
	const router = useRouter();
	const id = profileId as Page["xolacerProfileId"];
	const read = useReadPage(id);
	const ready = read.phase === "ready" ? read : undefined;
	const { ask, sending, sheet } = useAsk({
		name: ready?.page.displayName,
		profileId: id,
		stepId,
	});
	const primerSeen = useAppStore((state) => state.xolacerPrimerSeen);
	return {
		actions: {
			ask: () => {
				if (primerSeen) {
					ask();
				} else if (sheet.inFront()) {
					router.push({
						params: { profileId, ...(stepId ? { stepId } : {}) },
						pathname: "/xolacers/primer",
					});
				}
			},
			close: sheet.close,
			edit: () => router.push("/xolacer-edit"),
			findOthers: () => sheet.toRoster(stepId),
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
			seeChats: sheet.toChats,
		},
		state: ready
			? {
					footer: ready.footer,
					needs: ready.needs,
					phase: "ready",
					sending,
					view: pageView(ready.page, {
						now: Date.now(),
						offline: ready.needs !== undefined,
					}),
				}
			: { phase: read.phase as Exclude<typeof read.phase, "ready"> },
	};
}

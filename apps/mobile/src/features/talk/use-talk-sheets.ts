import { router } from "expo-router";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useCredits } from "@/lib/credits/use-credits";
import { talkCredits } from "@/lib/talk/talk-time";
import { useCompanionName } from "@/lib/talk/use-companion-name";
import { useTalkStyle } from "@/lib/talk/use-talk-style";
import type { TalkSheets } from "./talk-sheets-data";

export function useTalkSheetsData(): TalkSheets {
	const style = useTalkStyle();
	const plus = usePlusEntitlement().status;
	return {
		actions: {
			openPlus() {
				router.back();
				usePaywall.getState().open("more_talk_time");
			},
			setDirectness: style.setDirectness,
			setPace: style.setPace,
		},
		state: {
			credits: talkCredits(useCredits()),
			directness: style.directness,
			name: useCompanionName(),
			pace: style.pace,
			plus,
		},
	};
}

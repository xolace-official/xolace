import { router } from "expo-router";
import { usePackSale } from "@/features/purchases/use-pack-sale";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useCredits } from "@/lib/credits/use-credits";
import { talkCredits } from "@/lib/talk/talk-time";
import { useCompanionName } from "@/lib/talk/use-companion-name";
import { useTalkStyle } from "@/lib/talk/use-talk-style";
import type { MoreFor } from "./sheets/more-talk-time-model";
import type { TalkSheets } from "./talk-sheets-data";

export function useTalkSheetsData(sheetFor: MoreFor): TalkSheets {
	const style = useTalkStyle();
	const plus = usePlusEntitlement().status;
	const credits = useCredits();
	const sale = usePackSale();
	return {
		actions: {
			buyPack: sale.buy,
			openPlus() {
				router.back();
				usePaywall
					.getState()
					.open(sheetFor === "piece" ? "piece_short" : "more_talk_time");
			},
			setDirectness: style.setDirectness,
			setPace: style.setPace,
		},
		state: {
			credits: talkCredits(credits),
			directness: style.directness,
			for: sheetFor,
			name: useCompanionName(),
			pace: style.pace,
			packs: sale.packs,
			plus,
			purchase: sale.purchase,
		},
	};
}

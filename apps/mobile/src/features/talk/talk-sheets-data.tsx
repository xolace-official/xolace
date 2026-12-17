import type { TalkPace } from "@xolace/backend/convex/lib/voices";
import { createContext, type ReactNode, use } from "react";
import type { PackForSale } from "@/features/purchases/credit-packs";
import type { PackPurchase } from "@/features/purchases/pack-purchase-model";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { Directness } from "@/lib/talk/use-talk-style";
import type { MoreFor } from "./sheets/more-talk-time-model";
import type { CreditsLeft } from "./talk-model";
import { useTalkSheetsData } from "./use-talk-sheets";

export interface TalkSheets {
	actions: {
		/** The "More talk time" sheet's Plus offer: closes it, opens the paywall. */
		openPlus: () => void;
		/** "Buy for someone else": closes the sheet, opens the give screen (#1028). */
		giveGift: () => void;
		/** Buys a pack, claims it, and waits for the balance to show it. */
		buyPack: (packId: string) => Promise<void>;
		setPace: (pace: TalkPace) => void;
		setDirectness: (directness: Directness) => void;
	};
	state: {
		name: string;
		pace: TalkPace;
		directness: Directness;
		credits: CreditsLeft;
		plus: PlusStatus;
		/** Credit packs for sale (#968): none until the `credits` offering exists. */
		packs: readonly PackForSale[];
		/** A pack purchase from the "More talk time" sheet, and how it's going. */
		purchase: PackPurchase;
		/** What "More talk time" was opened for: a talk, or a piece short of credits (#1002). */
		for: MoreFor;
	};
}

const TalkSheetsContext = createContext<TalkSheets | null>(null);

export function TalkSheetsProvider({
	value,
	children,
}: {
	value: TalkSheets;
	children: ReactNode;
}) {
	return <TalkSheetsContext value={value}>{children}</TalkSheetsContext>;
}

export function useTalkSheets(): TalkSheets {
	const sheets = use(TalkSheetsContext);
	if (!sheets) {
		throw new Error("useTalkSheets needs a TalkSheetsProvider above it");
	}
	return sheets;
}

export function TalkSheetsData({
	children,
	for: sheetFor = "talk",
}: {
	children: ReactNode;
	for?: MoreFor;
}) {
	const value = useTalkSheetsData(sheetFor);
	return <TalkSheetsProvider value={value}>{children}</TalkSheetsProvider>;
}

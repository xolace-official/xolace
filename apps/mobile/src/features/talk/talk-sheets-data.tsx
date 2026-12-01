import type { TalkPace } from "@xolace/backend/convex/lib/voices";
import { createContext, type ReactNode, use } from "react";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { Directness } from "@/lib/talk/use-talk-style";
import type { CreditsLeft } from "./talk-model";
import { useTalkSheetsData } from "./use-talk-sheets";

export type TalkSheets = {
	state: {
		name: string;
		pace: TalkPace;
		directness: Directness;
		credits: CreditsLeft;
		plus: PlusStatus;
	};
	actions: {
		/** The "More talk time" sheet's Plus offer: closes it, opens the paywall. */
		openPlus: () => void;
		setPace: (pace: TalkPace) => void;
		setDirectness: (directness: Directness) => void;
	};
};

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

export function TalkSheetsData({ children }: { children: ReactNode }) {
	const value = useTalkSheetsData();
	return <TalkSheetsProvider value={value}>{children}</TalkSheetsProvider>;
}

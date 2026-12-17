import { createContext, type ReactNode, use } from "react";
import type { ActivityView } from "./activity/activity-model";
import type { PacksView } from "./packs/packs-model";
import type { PlanView } from "./plan/plan-model";
import type { BalanceView } from "./plus-credits-model";
import { usePlusCredits } from "./use-plus-credits";

export interface PlusCredits {
	actions: {
		buyPack: (packId: string) => void;
		/** A free user's way to the Xolace+ paywall. */
		openPlus: () => void;
		/** A Plus user's RevenueCat Customer Center. */
		manage: () => void;
		/** Restores Xolace+ from the store. Never grants credits. */
		restore: () => void;
		/** A "Made a piece" row's piece, in the composer's thread (#997). */
		openPiece: (pieceId: string) => void;
	};
	state: {
		balance: BalanceView;
		plan: PlanView;
		/** Null while no pack is for sale and none is being bought. */
		packs: PacksView | null;
		activity: ActivityView;
		restoring: boolean;
	};
}

const PlusCreditsContext = createContext<PlusCredits | null>(null);

export function PlusCreditsProvider({
	value,
	children,
}: {
	value: PlusCredits;
	children: ReactNode;
}) {
	return <PlusCreditsContext value={value}>{children}</PlusCreditsContext>;
}

export function PlusCreditsData({ children }: { children: ReactNode }) {
	return (
		<PlusCreditsProvider value={usePlusCredits()}>
			{children}
		</PlusCreditsProvider>
	);
}

export function usePlusCreditsScreen(): PlusCredits {
	const value = use(PlusCreditsContext);
	if (!value) {
		throw new Error(
			"usePlusCreditsScreen needs a PlusCreditsProvider above it"
		);
	}
	return value;
}

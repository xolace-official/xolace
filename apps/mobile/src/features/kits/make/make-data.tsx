import { createContext, type ReactNode, use } from "react";
import type { KitNeed } from "@/components/support-kit/support-kit-model";
import type { ShareKit } from "../share/use-share-kit";
import type { Addable } from "./item/addable";
import type { ItemWords, MakeFrom, MakeKit, MakeStep } from "./make-model";
import type { AddableContent } from "./new-items";
import type { MakeWay } from "./use-draft";
import { useMakeKit } from "./use-make-kit";

export type MakeKitState =
	| { phase: "drafting" | "failed" | "closed" | "too_few" }
	/** From scratch: saying when it's for, before Xolace picks (#1239). */
	| {
			kit: MakeKit;
			needs: readonly KitNeed[] | undefined;
			phase: "starting";
	  }
	| {
			kit: MakeKit;
			/** The needs to pick from; undefined while they load. */
			needs: readonly KitNeed[] | undefined;
			phase: "making";
			saving: boolean;
			/** Every step in turn, rather than one opened from the overview. */
			walking: boolean;
	  }
	| { kit: MakeKit; offerShare: boolean; phase: "saved" };

export interface MakeKitScreenData {
	actions: {
		/** One pick from what can go in a kit: added at once, or on its own sheet. */
		add: (what: Addable) => void;
		addContent: (
			kind: AddableContent,
			content: { key: string; name: string }
		) => void;
		/** From scratch, once they've said when it's for: Xolace picks what fits. */
		askForPicks: () => void;
		/** "Not right now" on the care sheet: back to the kit, words kept. */
		closeCare: () => void;
		/** Leaves for "Your kits", once saved. */
		done: () => void;
		editItem: (key: string) => void;
		keepMine: (key: string) => void;
		leaveSheet: () => void;
		/** Next in the walk, else back to the overview. */
		leaveStep: (step: MakeStep) => void;
		/** "Make a piece for this kit": Make, starting from its "for when…" (#1239). */
		makePiece: () => void;
		openStep: (step: MakeStep) => void;
		retry: () => void;
		save: () => void;
		setCover: (coverKey: string) => void;
		setForWhen: (forWhen: string) => void;
		setName: (name: string) => void;
		toggleItem: (key: string) => void;
		toggleNeed: (slug: string) => void;
		takeXolaces: (key: string) => void;
		viewKit: () => void;
		walk: () => void;
		/** Their words from the item sheet: a new step, or over the item's own. */
		writeItem: (words: ItemWords, key?: string) => void;
	};
	/** Their "for when…" line reads as a crisis: the care sheet is open (#1239). */
	care: boolean;
	/** Which way in: their tools, from scratch, a kit they have, or one they made. */
	from: MakeFrom;
	/** This kit's own, before it is saved and has an id. */
	kitKey: string;
	/** "Send a link", once saved (#1240). */
	share: ShareKit;
	state: MakeKitState;
}

const Context = createContext<MakeKitScreenData | null>(null);

export function MakeKitProvider({
	value,
	children,
}: {
	value: MakeKitScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function MakeKitData({
	children,
	way,
}: {
	children: ReactNode;
	way: MakeWay;
}) {
	return <MakeKitProvider value={useMakeKit(way)}>{children}</MakeKitProvider>;
}

export function useMakeKitScreen(): MakeKitScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useMakeKitScreen outside MakeKitData");
	}
	return value;
}

/** The kit being made; null once saved, or before the draft arrives. */
export function useKitInHand() {
	const { state } = useMakeKitScreen();
	return state.phase === "making" ? state : null;
}

import { createContext, type ReactNode, use } from "react";
import type { KitNeed } from "@/components/support-kit/support-kit-model";
import type { Addable } from "./item/addable";
import type { ItemWords, MakeKit, MakeStep } from "./make-model";
import type { AddableContent } from "./new-items";
import { useMakeKit } from "./use-make-kit";

export type MakeKitState =
	| { phase: "drafting" | "failed" | "closed" | "too_few" }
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
		/** Leaves for "Your kits", once saved. */
		done: () => void;
		editItem: (key: string) => void;
		keepMine: (key: string) => void;
		leaveSheet: () => void;
		/** Next in the walk, else back to the overview. */
		leaveStep: (step: MakeStep) => void;
		openStep: (step: MakeStep) => void;
		retry: () => void;
		save: () => void;
		/** "Send a link" and "Put it on the shelf", until sharing ships (#1240). */
		share: () => void;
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
	prompted,
}: {
	children: ReactNode;
	prompted: boolean;
}) {
	return (
		<MakeKitProvider value={useMakeKit(prompted)}>{children}</MakeKitProvider>
	);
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

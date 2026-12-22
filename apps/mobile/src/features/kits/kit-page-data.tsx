import { createContext, type ReactNode, use } from "react";
import type {
	KitPageItem,
	KitPageKit,
} from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import type { DeviceFills } from "./items/device-fills";
import type { ReachOutFill } from "./items/plain-item-model";
import type { InstalledKit, KitChange } from "./kit-page-model";
import { useKitPage } from "./use-kit-page";

export type KitPageState =
	| { phase: "loading" }
	/** Switched off, taken down, delisted, withdrawn, or never was. */
	| { phase: "closed" }
	| {
			phase: "ready";
			/** A change to their copy still running (#1236); absent when none. */
			changing?: KitChange | null;
			/** This phone's contacts in their copy's reach out slots, by item key. */
			contacts: DeviceFills;
			/** Their copy, once they've added the kit; null before. */
			installed: InstalledKit | null;
			isMaker: boolean;
			kit: KitPageKit;
	  };

export interface KitPageScreenData {
	actions: {
		/** One tap, no dialog: adds the kit, or opens the copy they have. */
		add: () => void;
		/** "I did it" on a plain item: marks its tool used. */
		didIt: (item: KitPageItem) => void;
		/** Opens the sheet that fills (or changes) a reach out slot. */
		fillReachOut: (item: KitPageItem, slot: string) => void;
		getHelp: () => void;
		/** Opens what the item points at; a no-op for one that opens nothing. */
		openItem: (item: KitPageItem) => void;
		/** Opens the maker on this kit's items (#1239): "Make your own from this". */
		remix: () => void;
		/** Takes one item off their copy, after the card's confirm (#1236). */
		removeItem: (item: KitPageItem) => void;
		/** Takes the whole kit off their copy, after the menu's confirm (#1236). */
		removeKit: () => void;
		/** Adds a removed item back, fresh from the kit's current version. */
		restoreItem: (item: KitPageItem) => void;
		/** Goes through to a filled slot's person, then marks the tool used. */
		reachOut: (
			item: KitPageItem,
			fill: ReachOutFill,
			how: "call" | "message"
		) => void;
		/** Their own minutes for a timer item. */
		setTimerMinutes: (item: KitPageItem, minutes: number) => void;
		/** Runs a timer item for these minutes, on its own screen. */
		startTimer: (item: KitPageItem, minutes: number) => void;
		/** "Your kits" under You. */
		viewYourKits: () => void;
	};
	state: KitPageState;
}

const Context = createContext<KitPageScreenData | null>(null);

export function KitPageProvider({
	value,
	children,
}: {
	value: KitPageScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function KitPageData({
	kitId,
	from,
	children,
}: {
	kitId: string;
	from: KitPageFrom;
	children: ReactNode;
}) {
	return (
		<KitPageProvider value={useKitPage(kitId, from)}>
			{children}
		</KitPageProvider>
	);
}

export function useKitPageScreen(): KitPageScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useKitPageScreen outside KitPageData");
	}
	return value;
}

/** The ready page's kit, for parts that draw only once it has loaded. */
export function useReadyKit(): Extract<KitPageState, { phase: "ready" }> {
	const { state } = useKitPageScreen();
	if (state.phase !== "ready") {
		throw new Error("useReadyKit before the kit loaded");
	}
	return state;
}

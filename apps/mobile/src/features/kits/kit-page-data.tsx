import type { Id } from "@xolace/backend/dataModel";
import { createContext, type ReactNode, use } from "react";
import type {
	KitPageItem,
	KitPageKit,
} from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import type { MakerBlock } from "./block/block-model";
import type { HowItsGoing } from "./going/going-model";
import type { DeviceFills } from "./items/device-fills";
import type { ReachOutFill } from "./items/plain-item-model";
import type {
	DelistedKit,
	HeldBackKit,
	InstalledKit,
	KitAt,
	KitChange,
	TakenDownKit,
} from "./kit-page-model";
import type { KitReview } from "./review-state";
import type { ShareKit } from "./share/use-share-kit";
import { useKitPage } from "./use-kit-page";

export type KitPageState =
	| { phase: "loading" }
	/** Switched off, someone else's that was taken down or delisted, withdrawn, its link closed, or never was. */
	| { phase: "closed" }
	| {
			phase: "ready";
			/** A kit of theirs they can change (#1243). */
			canEdit: boolean;
			/** They may make their own from their copy: someone else's, and not a delisted one (#1239, #1247). */
			canRemix: boolean;
			/** A delisted kit of theirs, changed: they may send it to have its link opened again (#1247). */
			canSendFix: boolean;
			/** They may send its link on (#1240). */
			canShare: boolean;
			/** A kit of theirs they may put on the shelf (#1244). */
			canSubmit: boolean;
			/** A change to their copy still running (#1236); absent when none. */
			changing?: KitChange | null;
			/** A kit of theirs that's off the shelf until it's fixed, and why (#1247). */
			delisted?: DelistedKit;
			/** This phone's contacts in their copy's reach out slots, by item key. */
			contacts: DeviceFills;
			/** What a remix of theirs has from something taken down since: only they can use it (#1248). */
			heldBack?: HeldBackKit;
			/** A kit of theirs others could have added: its numbers, as of Monday (#1254). */
			howItsGoing?: HowItsGoing;
			/** Their copy, once they've added the kit; null before. */
			installed: InstalledKit | null;
			isMaker: boolean;
			kit: KitPageKit;
			/** Shared by link, and never checked by Xolace. */
			linkOnly: boolean;
			/** Who made it, when they may block that person or did (#1253). */
			makerBlock?: MakerBlock;
			/** A kit of theirs no one else ever had: removing it deletes it. */
			neverShared: boolean;
			/** A shelf kit of theirs, closed to anyone new: nothing in it opens (#1245). */
			nothingLeft: boolean;
			/** A kit of theirs that's on the shelf: their changes go up by review (#1245). */
			onShelf: boolean;
			/** What a review still has to tell or ask them, gone content too: theirs alone (#1244). */
			review: KitReview | null;
			/** A kit of theirs whose link is open. */
			sharing: boolean;
			/** A kit of theirs that was taken down, and why (#1248): nothing of it is left to use. */
			takenDown?: TakenDownKit;
			/** "Take it back" is still running. */
			takingBack?: boolean;
			/** Someone else's kit Xolace hasn't checked: adding from it asks first. */
			unchecked: boolean;
			/** Their changes aren't out: its link still opens the version before (#1243). */
			unsent: boolean;
			/** The Xolacer who made it, when their profile opens for this person (#1246). */
			xolacerProfileId?: Id<"emotional_profiles">;
	  };

export interface KitPageScreenData {
	actions: {
		/** Adds the kit; one that's unchecked, after its alert (`top/unchecked.ts`). */
		add: () => void;
		/** Opens the note to the team about a rejection (#1245). */
		appeal: () => void;
		/** Blocks the person who made it, after the menu's confirm (#1253). */
		blockMaker: () => void;
		/** "I did it" on a plain item: marks its tool used. */
		didIt: (item: KitPageItem) => void;
		/** Opens the sheet that fills (or changes) a reach out slot. */
		fillReachOut: (item: KitPageItem, slot: string) => void;
		/** Puts an item of their copy in their own words (#1243). */
		editItem: (item: KitPageItem) => void;
		/** Opens the maker on a kit of theirs, to change it (#1243). */
		editKit: () => void;
		getHelp: () => void;
		/** Opens the profile of the Xolacer who made it, with their other kits (#1246). */
		openMaker: () => void;
		/** Opens what the item points at; a no-op for one that opens nothing. */
		openItem: (item: KitPageItem) => void;
		/** Opens a kit someone made from theirs, on the shelf (#1254). */
		openRemix: (kitId: string) => void;
		/** Opens the shelf consent (#1244): "Put it on the shelf". */
		putOnShelf: () => void;
		/** Opens the maker on this kit's items (#1239): "Make your own from this". */
		remix: () => void;
		/** Opens the sheet that reports it (#1247). */
		report: () => void;
		/** Takes one item off their copy, after the card's confirm (#1236). */
		removeItem: (item: KitPageItem) => void;
		/** Takes the whole kit off their copy, after the menu's confirm (#1236). */
		removeKit: () => void;
		/** Adds a removed item back, fresh; on an unchecked kit, after its alert. */
		restoreItem: (item: KitPageItem) => void;
		/** Goes through to a filled slot's person, then marks the tool used. */
		reachOut: (
			item: KitPageItem,
			fill: ReachOutFill,
			how: "call" | "message"
		) => void;
		/** Whether Xolace may offer something from this kit unasked (#1251). */
		setSuggestions: (on: boolean) => void;
		/** Their own minutes for a timer item. */
		setTimerMinutes: (item: KitPageItem, minutes: number) => void;
		/**
		 * Closes their kit's link for good, after the menu's confirm (#1240). On the
		 * shelf, it leaves that too (#1246).
		 */
		stopSharing: () => void;
		/** Runs a timer item for these minutes, on its own screen. */
		startTimer: (item: KitPageItem, minutes: number) => void;
		/** Takes their kit out of review, to change it (#1244). */
		takeBack: () => void;
		/** An item they edited goes back to the maker's words, after the card's confirm. */
		takeMakers: (item: KitPageItem) => void;
		unblockMaker: () => void;
		/** "Your kits" under You. */
		viewYourKits: () => void;
	};
	/** Sends a delisted kit of theirs to have its link opened again (#1247). */
	fix: ShareKit;
	/** "Share" and "Send a link" (#1240). */
	share: ShareKit;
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
	at,
	from,
	children,
}: {
	at: KitAt;
	from: KitPageFrom;
	children: ReactNode;
}) {
	return (
		<KitPageProvider value={useKitPage(at, from)}>{children}</KitPageProvider>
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

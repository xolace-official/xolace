import { createContext, type ReactNode, use } from "react";
import type { KitCard } from "@/components/support-kit/support-kit-model";
import type { DoorId } from "@/features/explore/copy";
import type {
	ContinueCard,
	ForYou,
	HomeItem,
	HomeTrack,
	Playable,
	ShelfTrack,
	ShortItem,
} from "@/features/explore/home/home-model";
import { useExploreHome } from "@/features/explore/home/use-explore-home";
import type { DayPhase } from "@/lib/day-phase";
import type { BrowseFrom } from "@/lib/now-playing/now-playing-store";

export type HomeFrom = Extract<BrowseFrom, `explore-${string}`> | "hub-new";

/** Explore's support kits section; null hides it (kits off, or none on the shelf). */
export interface KitsSection {
	kits: KitCard[];
	line: string;
	title: string;
}

export interface HomeState {
	canPreview: boolean;
	cont: ContinueCard[] | undefined;
	featured: ShelfTrack | null | undefined;
	forYou: ForYou | null | undefined;
	fresh: ShelfTrack[] | undefined;
	hearing: string | null;
	hour: HomeTrack[] | undefined;
	kits: KitsSection | null | undefined;
	locked: boolean;
	nowPlaying: string | null;
	phase: DayPhase;
	playing: boolean;
	short: ShortItem[] | undefined;
	startPicked?: boolean;
}

export interface HomeActions {
	door: (id: DoorId) => void;
	hearEnd: (key: string) => void;
	hearStart: (key: string, slug: string) => void;
	open: (it: HomeItem, from: HomeFrom) => void;
	openKit: (kitId: string) => void;
	playHere: (t: Playable, from: HomeFrom, at?: number) => void;
	removeContinue: (c: ContinueCard) => void;
	resume: (c: ContinueCard) => void;
	stopUsingSessions: () => void;
}

export interface Home {
	actions: HomeActions;
	state: HomeState;
}

const HomeContext = createContext<Home | null>(null);

export function useHome(): Home {
	const home = use(HomeContext);
	if (!home) {
		throw new Error("useHome needs a HomeProvider");
	}
	return home;
}

export function HomeProvider({
	value,
	children,
}: {
	value: Home;
	children: ReactNode;
}) {
	return <HomeContext value={value}>{children}</HomeContext>;
}

export function HomeData({ children }: { children: ReactNode }) {
	return <HomeProvider value={useExploreHome()}>{children}</HomeProvider>;
}

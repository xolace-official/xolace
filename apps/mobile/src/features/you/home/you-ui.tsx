import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useEffect,
	useRef,
	useState,
} from "react";
import type { CollapsingTabsRef } from "react-native-collapsible-tab";

const RING_MS = 2600;

export type YouTab = "insights" | "follow-ups";

export interface YouUiStart {
	tab?: YouTab;
	tip?: boolean;
	toDays?: boolean;
	toTop?: boolean;
	toWeek?: boolean;
	weekHeld?: number;
	weekRing?: boolean;
}

export type ScrollTarget = "top" | "days" | "week";

interface YouUi {
	closeTip: () => void;
	placeTip: (top: number) => void;
	scrollTo: { target: ScrollTarget; key: number } | null;
	startTab: YouTab | undefined;
	tabs: RefObject<CollapsingTabsRef | null>;
	tapWeek: () => void;
	tip: { open: boolean; top: number };
	toggleTip: (top: number) => void;
	weekHeld: number | null;
	weekRing: boolean;
}

const UiContext = createContext<YouUi | null>(null);

export function YouUiProvider({
	start,
	children,
}: {
	start?: YouUiStart;
	children: ReactNode;
}) {
	const [tip, setTip] = useState({ open: start?.tip ?? false, top: 0 });
	const [weekRing, setWeekRing] = useState(start?.weekRing ?? false);
	const [scrollTo, setScrollTo] = useState<YouUi["scrollTo"]>(() => {
		const target = startTarget(start);
		return target ? { key: 1, target } : null;
	});
	const tabs = useRef<CollapsingTabsRef | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the pending timer on unmount.
	useEffect(() => () => clearTimeout(timer.current), []);

	const value: YouUi = {
		closeTip: () => setTip((t) => (t.open ? { ...t, open: false } : t)),
		placeTip: (top) => setTip((t) => (t.top === top ? t : { ...t, top })),
		scrollTo,
		startTab: start?.tab,
		tabs,
		tapWeek: () => {
			setTip((t) => ({ ...t, open: false }));
			tabs.current?.jumpToTab("insights", false);
			setScrollTo({ key: Date.now(), target: "days" });
			setWeekRing(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setWeekRing(false), RING_MS);
		},
		tip,
		toggleTip: (top) => setTip((t) => ({ open: !t.open, top })),
		weekHeld: start?.weekHeld ?? null,
		weekRing,
	};
	return <UiContext value={value}>{children}</UiContext>;
}

function startTarget(start: YouUiStart | undefined): ScrollTarget | null {
	if (start?.toWeek) {
		return "week";
	}
	if (start?.toDays) {
		return "days";
	}
	return start?.toTop ? "top" : null;
}

export function useYouUi(): YouUi {
	const value = use(UiContext);
	if (!value) {
		throw new Error("useYouUi needs a YouUiProvider above it");
	}
	return value;
}

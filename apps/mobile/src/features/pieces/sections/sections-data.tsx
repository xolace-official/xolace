import { createContext, type ReactNode, use } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import type { LyricsChoice, SheetPlan } from "./sections-model";
import type { StyleHintState, ToldStyles } from "./style-model";
import { useSections } from "./use-sections";

/** The Sections sheet (#1001): the plan being shaped, and what the sheet can do to it. */
export interface Sections {
	actions: {
		/**
		 * Drafts the parts from the description; free, nothing kept until
		 * generate. Lines written go in as they are, unless `choice` is "new":
		 * then the sung parts get fresh lines.
		 */
		draft: (choice?: LyricsChoice) => Promise<void>;
		edit: (change: (sheet: SheetPlan) => SheetPlan) => void;
		/** Adds a part at the end, up to eight. */
		addPart: () => void;
		clear: () => void;
		/**
		 * ✓: the composer takes the plan (or no plan, once cleared). A typed
		 * style it can't add is told first, and the sheet stays that once.
		 */
		keep: () => void;
		/** ✕: the composer's plan stays as it was. */
		close: () => void;
		closeCare: () => void;
		/**
		 * A style being typed on the whole piece (`key` null) or on one part,
		 * null once its field closes: ✓ keeps it too, where it can be added.
		 */
		typeStyle: (key: string | null, text: string | null) => void;
		/** Return or leaving the field didn't add this style: why shows under it. */
		tellStyle: (key: string | null, text: string) => void;
		/** Opens what a style is, asked on the whole piece (null) or on the part named. */
		showHint: (partName: string | null) => void;
		closeHint: () => void;
	};
	state: {
		/** The plan as edited; null before a draft, or once cleared. */
		sheet: SheetPlan | null;
		description: string;
		lengthS: number;
		/** Lyrics are on: the parts carry lines. */
		sung: boolean;
		drafting: boolean;
		/**
		 * With lines written, the draft buttons' menu: keep them or write new
		 * ones; empty, and one tap drafts (`lyricsChoices`).
		 */
		lyricsChoices: readonly LyricsChoice[];
		/** Drafting needs Xolace; editing the plan doesn't (#1009). */
		reach: Reach;
		/** Why a draft didn't come, or why ✓ can't keep the plan yet. */
		notice: string | null;
		/** The words read as a crisis: the care sheet is open. */
		care: boolean;
		/** What a style is (#1040), over the sheet. */
		hint: StyleHintState;
		/** Styles in their fields the maker's been told can't be added, and why shows under. */
		told: ToldStyles;
	};
}

const SectionsContext = createContext<Sections | null>(null);

export function SectionsProvider({
	value,
	children,
}: {
	value: Sections;
	children: ReactNode;
}) {
	return <SectionsContext value={value}>{children}</SectionsContext>;
}

export function SectionsData({ children }: { children: ReactNode }) {
	return <SectionsProvider value={useSections()}>{children}</SectionsProvider>;
}

export function useSectionsSheet(): Sections {
	const sections = use(SectionsContext);
	if (!sections) {
		throw new Error("useSectionsSheet needs a SectionsProvider above it");
	}
	return sections;
}

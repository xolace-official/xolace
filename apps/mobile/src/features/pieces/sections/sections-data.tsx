import { createContext, type ReactNode, use } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import type { SheetPlan } from "./sections-model";
import { useSections } from "./use-sections";

/** The Sections sheet (#1001): the plan being shaped, and what the sheet can do to it. */
export type Sections = {
	state: {
		/** The plan as edited; null before a draft, or once cleared. */
		sheet: SheetPlan | null;
		description: string;
		lengthS: number;
		/** Lyrics are on: the parts carry lines. */
		sung: boolean;
		drafting: boolean;
		/** Drafting needs Xolace; editing the plan doesn't (#1009). */
		reach: Reach;
		/** Why a draft didn't come, or why ✓ can't keep the plan yet. */
		notice: string | null;
		/** The words read as a crisis: the care sheet is open. */
		care: boolean;
	};
	actions: {
		/** Drafts the parts from the description; free, nothing kept until generate. */
		draft: () => Promise<void>;
		edit: (change: (sheet: SheetPlan) => SheetPlan) => void;
		/** Adds a part at the end, up to eight. */
		addPart: () => void;
		clear: () => void;
		/** ✓: the composer takes the plan (or no plan, once cleared). */
		keep: () => void;
		/** ✕: the composer's plan stays as it was. */
		close: () => void;
		closeCare: () => void;
	};
};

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

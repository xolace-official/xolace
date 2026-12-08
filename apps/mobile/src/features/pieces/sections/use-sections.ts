import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef, useState } from "react";
import { useReach } from "@/lib/connection/use-connection";
import { trackDraftAsked } from "@/lib/piece-analytics";
import { afterPlanDrafted } from "../composed-model";
import { draftNotice } from "../pieces-model";
import type { PlanSections } from "../words-model";
import { useComposing, useProvenance, useUpdateWords } from "../words-store";
import type { Sections } from "./sections-data";
import {
	addPart,
	fromSheet,
	type LyricsChoice,
	lyricsChoices,
	lyricsForDraft,
	type SheetPlan,
	sheetProblem,
	toSheet,
} from "./sections-model";
import {
	addTyped,
	NO_HINT,
	type ToldStyles,
	untoldStyles,
} from "./style-model";

/**
 * The Sections sheet's data (#1001). It edits its own copy of the
 * composer's plan: ✓ hands it back, ✕ drops it. Drafting is free, from
 * Draft for me's daily drafts, and holds and stores nothing.
 */
export function useSections(): Sections {
	const words = useComposing("words");
	const { update: updateWords } = useUpdateWords();
	const draftSections = useAction(api.pieces.draft.sections);
	// A draft queued offline would replace the plan later (#1009).
	const reach = useReach();
	const [sheet, setSheet] = useState<SheetPlan | null>(() =>
		words.sections ? toSheet(words.sections) : null
	);
	const [drafting, setDrafting] = useState(false);
	const [line, setLine] = useState<string | null>(null);
	const [care, setCare] = useState(false);
	const [hint, setHint] = useState(NO_HINT);
	// Keys for parts added here, unlike the drafted ones.
	const added = useRef(0);
	const drafts = useRef(0);
	// Styles still in their fields, by part key (null: the whole piece).
	const typed = useRef(new Map<string | null, string>());
	const [told, setTold] = useState<ToldStyles>(new Map());
	const posthog = usePostHog();
	const provenance = useProvenance();
	// The last plan drafted here, as ✓ would keep it: piece_started says
	// whether the maker changed it (#1011). Only once ✓ keeps the sheet.
	const drafted = useRef<PlanSections | null | undefined>(undefined);
	const sung = words.lyricsOn;
	const description = words.description.trim();

	const draft = async (choice?: LyricsChoice) => {
		if (reach !== "reachable") {
			return;
		}
		trackDraftAsked(posthog, "sections");
		setDrafting(true);
		setLine(null);
		try {
			const result = await draftSections({
				description,
				lengthS: words.lengthS,
				// The lines written, laid in as they are, unless the maker asked
				// for new ones: Draft again keeps them by default.
				lyrics: lyricsForDraft(sheet, words, choice),
				sung,
			});
			if (result.outcome === "drafted") {
				drafts.current += 1;
				const plan = toSheet(result.sections, drafts.current);
				drafted.current = fromSheet(plan);
				setSheet(plan);
			}
			setLine(draftNotice(result));
			setCare(result.outcome === "crisis");
		} catch (e) {
			// The sheet stays as it was.
			console.error("[pieces] sections draft failed:", e);
			setLine(draftNotice({ outcome: "kept" }));
		} finally {
			setDrafting(false);
		}
	};

	const problem = sheet ? sheetProblem(sheet, sung) : null;

	// While a draft runs the sheet is locked: its reply replaces the whole
	// plan, so a change made meanwhile would be lost.
	return {
		actions: {
			addPart: () => {
				if (drafting) {
					return;
				}
				added.current += 1;
				setSheet((s) => s && addPart(s, `added-${added.current}`));
			},
			clear: () => {
				if (drafting) {
					return;
				}
				setSheet(null);
				setLine(null);
				typed.current.clear();
				setTold(new Map());
			},
			close: () => router.back(),
			closeCare: () => setCare(false),
			closeHint: () => setHint((h) => ({ ...h, open: false })),
			draft,
			edit: (change) => {
				if (drafting) {
					return;
				}
				setSheet((s) => s && change(s));
				setLine(null);
			},
			keep: () => {
				if (problem) {
					return;
				}
				// A style ✓ would leave out is said first; the next ✓ goes ahead.
				const untold = sheet && untoldStyles(sheet, typed.current, told);
				if (untold?.size) {
					setTold(new Map([...told, ...untold]));
					return;
				}
				updateWords((s) => ({
					words: {
						...s.words,
						sections: sheet && fromSheet(addTyped(sheet, typed.current)),
					},
				}));
				const plan = drafted.current;
				if (plan !== undefined) {
					provenance.change((p) => afterPlanDrafted(p, plan));
				}
				router.back();
			},
			showHint: (partName) => setHint({ open: true, partName }),
			tellStyle: (key, text) => setTold((t) => new Map(t).set(key, text)),
			typeStyle: (key, text) => {
				if (text === null) {
					typed.current.delete(key);
					setTold((t) => {
						if (!t.has(key)) {
							return t;
						}
						const rest = new Map(t);
						rest.delete(key);
						return rest;
					});
				} else {
					typed.current.set(key, text);
				}
			},
		},
		state: {
			care,
			description,
			drafting,
			hint,
			lengthS: words.lengthS,
			lyricsChoices: lyricsChoices(sheet, words),
			notice: problem ?? line,
			reach,
			sheet,
			sung,
			told,
		},
	};
}

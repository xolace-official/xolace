import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { useReach } from "@/lib/connection/use-connection";
import { draftNotice } from "../pieces-model";
import { useComposing, useUpdateWords } from "../words-store";
import type { Sections } from "./sections-data";
import {
	addPart,
	fromSheet,
	linesToKeep,
	type SheetPlan,
	sheetProblem,
	toSheet,
} from "./sections-model";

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
	// Keys for parts added here, unlike the drafted ones.
	const added = useRef(0);
	const sung = words.lyricsOn;
	const description = words.description.trim();

	const draft = async () => {
		if (reach !== "reachable") {
			return;
		}
		setDrafting(true);
		setLine(null);
		try {
			const result = await draftSections({
				description,
				lengthS: words.lengthS,
				// The maker's lines, laid in as written: Draft again keeps them.
				lyrics: linesToKeep(sheet, words),
				sung,
			});
			if (result.outcome === "drafted") {
				setSheet(toSheet(result.sections));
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
			},
			close: () => router.back(),
			closeCare: () => setCare(false),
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
				updateWords((s) => ({
					words: { ...s.words, sections: sheet && fromSheet(sheet) },
				}));
				router.back();
			},
		},
		state: {
			care,
			description,
			drafting,
			lengthS: words.lengthS,
			notice: problem ?? line,
			reach,
			sheet,
			sung,
		},
	};
}

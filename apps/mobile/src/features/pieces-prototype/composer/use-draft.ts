// PROTOTYPE (#986): the maker's words and choices, kept through refusals. Throwaway.
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { canAfford, openCareSheet } from "./controls";
import { getPlan, planLyrics, setPlan } from "./plan";
import {
	type Draft,
	generate,
	KINDLING_DRAFT,
	type Length,
	type Outcome,
	restored,
	useComposerState,
} from "./store";

const DRAFT_MS = 900;
const CHECK_MS = 700;

export function useDraft() {
	const { from } = useLocalSearchParams<{ from?: string }>();
	const kindling = from === "kindling";
	const { scenario, pieces, restore } = useComposerState();
	const [description, setDescription] = useState(
		kindling ? KINDLING_DRAFT : ""
	);
	const [lyricsOn, setLyricsOnRaw] = useState(false);
	const [lyrics, setLyrics] = useState("");
	const [length, setLengthRaw] = useState<Length>(60);
	const [touched, setTouched] = useState(false);
	const [drafting, setDrafting] = useState<"description" | "lyrics" | null>(
		null
	);
	const [checking, setChecking] = useState(false);
	const [refusal, setRefusal] = useState<Exclude<
		Outcome,
		{ kind: "started" } | { kind: "crisis" }
	> | null>(null);
	const [privacySeen, setPrivacySeen] = useState(false);

	// #982: 1 min instrumental, 2 min with lyrics, until the maker picks a length.
	const setLyricsOn = (on: boolean) => {
		setLyricsOnRaw(on);
		if (!touched) {
			setLengthRaw(on ? 120 : 60);
		}
		if (on) {
			setPrivacySeen(true);
		}
	};
	const setLength = (l: Length) => {
		setTouched(true);
		setLengthRaw(l);
	};

	const draft = (what: "description" | "lyrics") => {
		setDrafting(what);
		setTimeout(() => {
			if (what === "description") {
				setDescription(
					"Gentle acoustic guitar and a hum of strings, hopeful but unhurried, like the first warm morning after a long winter."
				);
			} else {
				setLyrics(
					"Morning finds the window first\nLight comes in before I do\nI don't have to have it figured\nJust to let the day come through"
				);
			}
			setDrafting(null);
		}, DRAFT_MS);
	};

	// A failed piece handed its words back ("Use these words"): fill the composer
	// as the maker left it. Nothing generates until they tap generate again.
	useEffect(() => {
		if (!restore) {
			return;
		}
		setDescription(restore.description);
		setLyricsOnRaw(restore.lyricsOn);
		setLyrics(restore.lyrics);
		setLengthRaw(restore.length);
		setTouched(true);
		setPlan(restore.plan);
		restored();
	}, [restore]);

	const busy = pieces.some(
		(p) => p.status === "waiting" || p.status === "making"
	);
	const ready =
		description.trim().length > 2 &&
		canAfford(length, scenario) &&
		!busy &&
		!checking;

	const submit = (onStarted: (id: string) => void) => {
		setRefusal(null);
		setChecking(true);
		// The server checks the words before any hold.
		setTimeout(() => {
			setChecking(false);
			const plan = getPlan();
			const words = plan && lyricsOn ? planLyrics(plan) : lyrics;
			const d: Draft = {
				asked: { description, length, lyrics, lyricsOn, plan },
				description,
				length,
				lyrics: words,
				lyricsOn,
			};
			const out = generate(d);
			if (out.kind === "crisis") {
				openCareSheet();
			} else if (out.kind === "started") {
				onStarted(out.id);
			} else {
				setRefusal(out);
			}
		}, CHECK_MS);
	};

	return {
		busy,
		checking,
		description,
		draft,
		drafting,
		kindling,
		length,
		lyrics,
		lyricsOn,
		privacySeen,
		ready,
		refusal,
		scenario,
		setDescription,
		setLength,
		setLyrics,
		setLyricsOn,
		setRefusal,
		submit,
	};
}
export type DraftApi = ReturnType<typeof useDraft>;

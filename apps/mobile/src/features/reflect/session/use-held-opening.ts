import { useAuth } from "@clerk/expo";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
	type Draft,
	type HeldOpening,
	isBegun,
	readReflectDraft,
	usePersistReflectDraft,
} from "@/lib/reflect-draft";
import { type Opening, sameOpening, stillSeen } from "../reflect-model";

interface Stored {
	held: HeldOpening | null;
	/** What Reflect would have shown over their words. Clearing them doesn't bring it up. */
	passed: Opening | null;
	/** How often they had come back to the app by then. */
	returns: number;
	/** What is on screen. */
	seen: Opening | null;
	/** The part of the day `seen` was put up in. */
	seenIn: string;
	userId: string | null | undefined;
}

/** Counts returns from the background. A glance at Control Center isn't one. */
function useReturns(): number {
	const [returns, setReturns] = useState(0);
	const away = useRef<boolean>(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: listens for the app coming back from the background (AppState).
	useEffect(() => {
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "background") {
				away.current = true;
			} else if (state === "active" && away.current) {
				away.current = false;
				setReturns((n) => n + 1);
			}
		});
		return () => sub.remove();
	}, []);
	return returns;
}

const NOTHING = { held: null, passed: null, seen: null };

/**
 * The opening their words are written under. It stays with the words, and in the
 * saved draft, until they are sent: only a question they chose to answer since
 * replaces it. With nothing written, or their words cleared, it is what they are
 * looking at, until they bring something else, a kept question turns out to be gone,
 * or they come back to the app in another part of the day. `ask` puts another question there, over their words too.
 */
export function useHeldOpening({
	asked,
	current,
	looking,
	draft,
	nothingNew,
	part,
	pickedAt,
	pickHeld = false,
	unsent,
}: {
	/** The question Reflect would ask now. Words already there never get a line. */
	asked: Opening;
	/** What Reflect would show now: a line, if there is one, else `asked`. */
	current: Opening;
	/** The words they have written and picked. */
	draft: Draft;
	/** The write screen is up. */
	looking: boolean;
	/** `current` is one they swapped away: what is on screen stays, whatever the time. */
	nothingNew: boolean;
	/** Which part of which day it is (`dayPartAt`). */
	part: string;
	/** Tells one pick from another. Never compared as a time: clocks move back. */
	pickedAt: number | undefined;
	/** That pick can't be asked over their words: it is held back for now, or a reminder brought it. */
	pickHeld?: boolean;
	/** The words are still a draft, even with an open session on screen. */
	unsent: boolean;
}): { ask: (question: Opening) => void; opening: Opening } {
	const { userId } = useAuth();
	const restore = (): HeldOpening => {
		const kept = readReflectDraft(userId);
		return kept?.opening
			? { opening: kept.opening, pickedAt: kept.pickedAt }
			: { opening: asked, pickedAt };
	};
	const returns = useReturns();
	const writing = isBegun(draft);
	const [stored, setStored] = useState<Stored>(() => ({
		...NOTHING,
		held: writing ? restore() : null,
		returns,
		seenIn: part,
		userId,
	}));
	const switched = stored.userId !== userId;
	let { held, passed, seen } = switched ? NOTHING : stored;
	if (writing) {
		held = switched
			? restore()
			: (held ?? { opening: seen ?? current, pickedAt });
		if (pickedAt !== undefined && pickedAt !== held.pickedAt) {
			held = { opening: pickHeld ? held.opening : asked, pickedAt };
		}
		seen = held.opening;
		passed = sameOpening(passed, current) ? passed : current;
	} else {
		held = null;
		// Let go, replaced or held back since they saw it: it can't be answered any more.
		if (seen?.source === "kept" && !sameOpening(seen, asked)) {
			seen = null;
		}
		if (!nothingNew && returns !== stored.returns && part !== stored.seenIn) {
			seen = null;
		}
		passed = sameOpening(passed, current) ? passed : null;
		seen = seen && passed ? seen : stillSeen(seen, current);
	}
	if (!looking) {
		seen = null;
	}
	const seenIn = seen === stored.seen ? stored.seenIn : part;
	if (
		held !== stored.held ||
		passed !== stored.passed ||
		returns !== stored.returns ||
		seen !== stored.seen ||
		switched
	) {
		setStored({ held, passed, returns, seen, seenIn, userId });
	}
	usePersistReflectDraft(userId, draft, held, unsent);
	return {
		ask: (question) =>
			setStored((s) => ({
				...s,
				// Words already there are held under `seen` from the next render.
				held: null,
				seen: question,
				seenIn: part,
			})),
		opening: held?.opening ?? seen ?? current,
	};
}

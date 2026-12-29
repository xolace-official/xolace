import { useAuth } from "@clerk/expo";
import { useState } from "react";
import {
	type HeldOpening,
	readReflectDraft,
	usePersistReflectDraft,
} from "../reflect-draft";
import { type Opening, sameOpening, stillSeen } from "../reflect-model";

interface Stored {
	held: HeldOpening | null;
	/** What Reflect would have shown over their words. Clearing them doesn't bring it up. */
	passed: Opening | null;
	/** What is on screen. */
	seen: Opening | null;
	userId: string | null | undefined;
}
const NOTHING = { held: null, passed: null, seen: null };

/**
 * The opening their words are written under. It stays with the words, and in the
 * saved draft, until they are sent: only a question they chose to answer since
 * replaces it. With nothing written, or their words cleared, it is what they are
 * looking at, until they bring something else.
 */
export function useHeldOpening({
	asked,
	current,
	looking,
	pickedAt,
	text,
	unsent,
}: {
	/** The question Reflect would ask now. Words already there never get a line. */
	asked: Opening;
	/** What Reflect would show now: a line, if there is one, else `asked`. */
	current: Opening;
	/** The write screen is up. */
	looking: boolean;
	/** Tells one pick from another. Never compared as a time: clocks move back. */
	pickedAt: number | undefined;
	text: string;
	/** The words are still a draft, even with an open session on screen. */
	unsent: boolean;
}): Opening {
	const { userId } = useAuth();
	const restore = (): HeldOpening => {
		const draft = readReflectDraft(userId);
		return draft?.opening
			? { opening: draft.opening, pickedAt: draft.pickedAt }
			: { opening: asked, pickedAt };
	};
	const writing = text.trim().length > 0;
	const [stored, setStored] = useState<Stored>(() => ({
		...NOTHING,
		held: writing ? restore() : null,
		userId,
	}));
	const switched = stored.userId !== userId;
	let { held, passed, seen } = switched ? NOTHING : stored;
	if (writing) {
		held = switched
			? restore()
			: (held ?? { opening: seen ?? current, pickedAt });
		if (pickedAt !== undefined && pickedAt !== held.pickedAt) {
			held = { opening: asked, pickedAt };
		}
		seen = held.opening;
		passed = sameOpening(passed, current) ? passed : current;
	} else {
		held = null;
		passed = sameOpening(passed, current) ? passed : null;
		seen = seen && passed ? seen : stillSeen(seen, current);
	}
	if (!looking) {
		seen = null;
	}
	if (
		held !== stored.held ||
		passed !== stored.passed ||
		seen !== stored.seen ||
		switched
	) {
		setStored({ held, passed, seen, userId });
	}
	usePersistReflectDraft(userId, text, held, unsent);
	return held?.opening ?? seen ?? current;
}

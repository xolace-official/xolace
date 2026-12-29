import { useAuth } from "@clerk/expo";
import { useState } from "react";
import {
	type HeldOpening,
	readReflectDraft,
	usePersistReflectDraft,
} from "../reflect-draft";
import { type Opening, stillSeen } from "../reflect-model";

/**
 * The opening their words are written under. It stays with the words, and in the
 * saved draft, until they are sent or cleared: only a question they chose to
 * answer since replaces it. With nothing written it is what they are looking at:
 * `current` as the write screen came up, or what they have brought since.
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
	const [stored, setStored] = useState(() => ({
		held: writing ? restore() : null,
		seen: null as Opening | null,
		userId,
	}));
	const switched = stored.userId !== userId;
	const seen = looking
		? stillSeen(switched ? null : stored.seen, current)
		: null;
	let { held } = stored;
	if (!writing) {
		held = null;
	} else if (switched) {
		held = restore();
	} else if (!held) {
		held = { opening: seen ?? current, pickedAt };
	}
	if (held && pickedAt !== undefined && pickedAt !== held.pickedAt) {
		held = { opening: asked, pickedAt };
	}
	if (held !== stored.held || seen !== stored.seen || switched) {
		setStored({ held, seen, userId });
	}
	usePersistReflectDraft(userId, text, held, unsent);
	return held?.opening ?? seen ?? current;
}

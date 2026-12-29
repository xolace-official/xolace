import { useAuth } from "@clerk/expo";
import { useState } from "react";
import {
	type HeldOpening,
	readReflectDraft,
	usePersistReflectDraft,
} from "../reflect-draft";
import type { Opening } from "../reflect-model";
import type { ReflectionStateName } from "./types";

/**
 * The opening their words are written under. It stays with the words, and in the
 * saved draft, until they are sent or cleared: only a question they chose to
 * answer since replaces it. With nothing written it is `current`.
 */
export function useHeldOpening({
	asked,
	current,
	pickedAt,
	screen,
	text,
}: {
	/** The question Reflect would ask now. Words already there never get a line. */
	asked: Opening;
	/** What Reflect would show now: a line, if there is one, else `asked`. */
	current: Opening;
	/** Tells one pick from another. Never compared as a time: clocks move back. */
	pickedAt: number | undefined;
	screen: ReflectionStateName;
	text: string;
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
		userId,
	}));
	let { held } = stored;
	if (!writing) {
		held = null;
	} else if (stored.userId !== userId) {
		held = restore();
	} else if (!held) {
		held = { opening: current, pickedAt };
	}
	if (held && pickedAt !== undefined && pickedAt !== held.pickedAt) {
		held = { opening: asked, pickedAt };
	}
	if (held !== stored.held || userId !== stored.userId) {
		setStored({ held, userId });
	}
	usePersistReflectDraft(userId, text, held, screen);
	return held?.opening ?? current;
}

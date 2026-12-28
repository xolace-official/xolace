import { useAuth } from "@clerk/expo";
import { useState } from "react";
import { readReflectDraft, usePersistReflectDraft } from "../reflect-draft";
import type { Opening } from "../reflect-model";
import type { ReflectionStateName } from "./types";

interface Held {
	at: number;
	opening: Opening;
	userId: string | null | undefined;
}

function restore(userId: Held["userId"]): Held | null {
	const draft = readReflectDraft(userId);
	return draft?.opening
		? { at: draft.savedAt, opening: draft.opening, userId }
		: null;
}

/**
 * The opening their words are written under. It stays with the words, and in the
 * saved draft, until they are sent or cleared: only a question picked since
 * replaces it. With nothing written it is `current`, what Reflect would show now.
 */
export function useHeldOpening(
	current: Opening,
	{
		pickedAt = 0,
		screen,
		text,
	}: {
		pickedAt: number | undefined;
		screen: ReflectionStateName;
		text: string;
	}
): Opening {
	const { userId } = useAuth();
	const [stored, setStored] = useState(() => restore(userId));
	let held = stored;
	if (text.trim()) {
		if (held && held.userId !== userId) {
			held = restore(userId);
		}
		if (!held || pickedAt > held.at) {
			held = { at: Date.now(), opening: current, userId };
		}
	} else {
		held = null;
	}
	if (held !== stored) {
		setStored(held);
	}
	usePersistReflectDraft(userId, text, held?.opening ?? null, screen);
	return held?.opening ?? current;
}

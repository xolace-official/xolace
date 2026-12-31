import type { Doc, Id } from "@xolace/backend/convex/_generated/dataModel";
import { createContext, type ReactNode, use } from "react";
import type { IconName } from "@/components/shared/icon";
import type {
	LetterOffer,
	NextInput,
	NextKey,
	Reminder,
	SavedMood,
	SessionFrom,
	SessionPath,
} from "./session-end-model";
import { useSessionEndData } from "./use-session-end";

export interface ListenerCard {
	id: string;
	listensTo: string;
	name: string;
	photoUrl?: string;
	present: boolean;
	rating?: number;
}

export type Domain = NonNullable<
	Doc<"sessions">["domainUnlock"]
>["domains"][number];

export interface NextParts {
	listenerAvatar: (listener: ListenerCard, size: number) => ReactNode;
	partIcon: (domain: Domain) => IconName;
	partName: (domain: Domain) => string;
}

/** What the kindling pitch may say (`api.paths.week.get`). */
export interface KindlingPitch {
	buyingMakesOne: boolean;
	/** `null` gives no date: free kindlings are off, or the next is already due. */
	nextFree: { at: number; now: number } | null;
}

export interface NextCards {
	kfree: KindlingPitch | null;
	listener: ListenerCard | null;
	unlock: readonly Domain[] | null;
	upsell: Domain | null;
}

export interface EndLetters {
	offer: (safeguard: boolean) => LetterOffer | undefined;
	openRead: () => void;
	openWrite: () => void;
	readShown: () => void;
	tile: ReactNode;
	writePassed: () => void;
	writeShown: () => void;
}

export interface SessionEnd {
	actions: {
		saveMood: (mood: SavedMood) => void;
		askFollowUp: (
			step: number,
			onClosed: (answer: string | null) => void
		) => void;
		share: (contributed: boolean) => void;
		keepQuestion: () => void;
		questionShown: () => void;
		/** One reminder of the question they kept, on or off. */
		remind: (on: boolean) => void;
		openReminderSettings: () => void;
		nextShown: (key: NextKey) => void;
		openNext: (key: NextKey) => void;
		done: () => void;
		another: () => void;
	};
	state: {
		ready: boolean;
		late: boolean;
		from: SessionFrom | null;
		words: string | null;
		/** One to keep for next time. */
		question: {
			kept: boolean;
			reminder: Reminder;
			replaces: boolean;
			text: string;
		} | null;
		day: { from: number; to: number } | null;
		slot: Omit<NextInput, "late" | "step">;
		cards: NextCards;
		letterTile: ReactNode;
		parts: NextParts;
		canAskFollowUp: boolean;
	};
}

const SessionEndContext = createContext<SessionEnd | null>(null);

export function SessionEndProvider({
	value,
	children,
}: {
	value: SessionEnd;
	children: ReactNode;
}) {
	return <SessionEndContext value={value}>{children}</SessionEndContext>;
}

export function SessionEndData({
	path,
	sessionId,
	letters,
	parts,
	children,
}: {
	path: SessionPath;
	sessionId: Id<"sessions"> | null;
	letters: EndLetters;
	parts: NextParts;
	children: ReactNode;
}) {
	const value = useSessionEndData({ letters, parts, path, sessionId });
	return <SessionEndProvider value={value}>{children}</SessionEndProvider>;
}

export function useSessionEnd(): SessionEnd {
	const value = use(SessionEndContext);
	if (!value) {
		throw new Error("useSessionEnd needs a SessionEndProvider above it");
	}
	return value;
}

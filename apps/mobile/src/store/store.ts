import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { create } from "zustand";
import { createJSONStorage, devtools, persist } from "zustand/middleware";
import type { TextureSetId } from "@/features/reflect/texture-sets";
import { LATEST_RELEASE } from "@/lib/release-notes";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	type AccountFlagsSlice,
	accountFlagsPersistedKeys,
	createAccountFlagsSlice,
} from "./account-flags-slice";
import {
	createPlusOfferSlice,
	type PlusOfferSlice,
	plusOfferPersistedKeys,
} from "./plus-offer-slice";
import {
	createRatingsSlice,
	type RatingsSlice,
	ratingsPersistedKeys,
} from "./ratings-slice";

interface ThemeSlice {
	colorThemeId: string;
	previousTheme: string | null;
	setColorThemeId: (id: string) => void;
	setPreviousTheme: (t: string | null) => void;
	setTheme: (t: "system" | "light" | "dark") => void;
	theme: "system" | "light" | "dark";
}

interface OnboardingSlice {
	accountPending: boolean;
	homeComposing: boolean;
	homeSheetBlocking: boolean;
	homeSheetOpen: boolean;
	introSeen: boolean;
	seatHeld: boolean;
	setAccountPending: (v: boolean) => void;
	setHomeComposing: (v: boolean) => void;
	setHomeSheetBlocking: (v: boolean) => void;
	setHomeSheetOpen: (v: boolean) => void;
	setIntroSeen: (v: boolean) => void;
	setSeatHeld: (v: boolean) => void;
}

export interface PendingEventPrompt {
	eventId?: Id<"monthlyEvents">;
	expiresAt: number;
	fromEntryId?: Id<"library_entries">;
	keptId?: Id<"kept_questions">;
	label?: string;
	/** When they chose to answer it; unset if they only read it. A new one replaces a draft's opening. */
	pickedAt?: number;
	text: string;
	/** Whose it is. An older app saved none: that one is nobody's. */
	userId?: string;
	/** A reminder brought it, not a choice made here: words already written keep their question. */
	yieldsToWords?: boolean;
}

/** The question waiting for this account. Signing out leaves it, for when they come back. */
export const pendingPromptOf = (
	prompt: PendingEventPrompt | null,
	userId: string | null | undefined
): PendingEventPrompt | null =>
	prompt && userId && prompt.userId === userId ? prompt : null;

interface TogglesSlice {
	bridgeIntroSeen: boolean;
	chatEnabledCached: boolean;
	/** Drops the question waiting for this account, never another's. */
	clearPendingPrompt: (userId: string | null | undefined) => void;
	dictationUpsellSeen: boolean;
	libraryIntroSeen: boolean;
	musicIntroSeen: boolean;
	nightModeEnabled: boolean;
	pendingEventPrompt: PendingEventPrompt | null;
	seenEventIds: { slug: string; seenAt: number }[];
	setBridgeIntroSeen: (v: boolean) => void;
	setChatEnabledCached: (v: boolean) => void;
	setDictationUpsellSeen: (v: boolean) => void;
	setLibraryIntroSeen: (v: boolean) => void;
	setMusicIntroSeen: (v: boolean) => void;
	setNightModeEnabled: (v: boolean) => void;
	setPendingEventPrompt: (prompt: PendingEventPrompt | null) => void;
	setShakeHintSeen: (v: boolean) => void;
	setSupportAudioIntroSeen: (v: boolean) => void;
	setVentIntroSeen: (v: boolean) => void;
	setXolacerPrimerSeen: (v: boolean) => void;
	shakeHintSeen: boolean;
	supportAudioIntroSeen: boolean;
	ventIntroSeen: boolean;
	xolacerPrimerSeen: boolean;
}

interface PreferencesSlice {
	hiddenProfileCards: ProfileCardId[];
	readByFire: boolean;
	readerTextSize: number;
	readingMode: ReadingModeKey;
	setReadByFire: (on: boolean) => void;
	setReaderTextSize: (n: number) => void;
	setReadingMode: (m: ReadingModeKey) => void;
	setTextureSetId: (id: TextureSetId) => void;
	textureSetId: TextureSetId;
	toggleProfileCard: (id: ProfileCardId) => void;
}

export type ReadingModeKey = "classic" | "clear" | "fire";

export type ProfileCardId = "calendar" | "rank" | "week";

interface UpdateCheckSlice {
	isNewVersionAvailable: boolean;
	isVersionChecked: boolean;
	setIsNewVersionAvailable: (v: boolean) => void;
	setIsVersionChecked: (v: boolean) => void;
}

interface LastNotificationSlice {
	clearLastNotification: () => void;
	lastNotification: {
		content: string;
		notificationId: Id<"notification_log">;
	} | null;
	setLastNotification: (
		n: { content: string; notificationId: Id<"notification_log"> } | null
	) => void;
}

/** The user's own line Reflect opens from, and where they wrote it. */
export interface OpeningLine {
	ref?: string;
	source: "quote_reply" | "past_moment";
	text: string;
}

interface ReplySeedSlice {
	clearReplySeed: () => void;
	replySeed: OpeningLine | null;
	setReplySeed: (seed: OpeningLine) => void;
}

export type AppState = ThemeSlice &
	OnboardingSlice &
	TogglesSlice &
	AccountFlagsSlice &
	PlusOfferSlice &
	RatingsSlice &
	PreferencesSlice &
	UpdateCheckSlice &
	LastNotificationSlice &
	ReplySeedSlice;

export const useAppStore = create<AppState>()(
	devtools(
		persist(
			(set) => ({
				accountPending: false,

				bridgeIntroSeen: false,
				chatEnabledCached: false,
				clearPendingPrompt: (userId) =>
					set((s) =>
						pendingPromptOf(s.pendingEventPrompt, userId)
							? { pendingEventPrompt: null }
							: {}
					),

				colorThemeId: "default",

				dictationUpsellSeen: false,

				homeComposing: false,
				homeSheetBlocking: false,
				homeSheetOpen: false,

				introSeen: false,

				libraryIntroSeen: false,
				musicIntroSeen: false,

				nightModeEnabled: true,

				pendingEventPrompt: null,

				previousTheme: null,

				seatHeld: false,

				seenEventIds: [],

				setAccountPending: (v) => set({ accountPending: v }),
				setBridgeIntroSeen: (v) => set({ bridgeIntroSeen: v }),
				setChatEnabledCached: (v) => set({ chatEnabledCached: v }),
				setColorThemeId: (id) => set({ colorThemeId: id }),
				setDictationUpsellSeen: (v) => set({ dictationUpsellSeen: v }),
				setHomeComposing: (v) => set({ homeComposing: v }),
				setHomeSheetBlocking: (v) => set({ homeSheetBlocking: v }),
				setHomeSheetOpen: (v) => set({ homeSheetOpen: v }),
				setIntroSeen: (v) => set({ introSeen: v }),
				setLibraryIntroSeen: (v) => set({ libraryIntroSeen: v }),
				setMusicIntroSeen: (v) => set({ musicIntroSeen: v }),
				setNightModeEnabled: (v) => set({ nightModeEnabled: v }),
				setPendingEventPrompt: (prompt) => set({ pendingEventPrompt: prompt }),
				setPreviousTheme: (t) => set({ previousTheme: t }),
				setSeatHeld: (v) => set({ seatHeld: v }),
				setShakeHintSeen: (v) => set({ shakeHintSeen: v }),
				setSupportAudioIntroSeen: (v) => set({ supportAudioIntroSeen: v }),
				setTheme: (t) => set({ theme: t }),
				setVentIntroSeen: (v) => set({ ventIntroSeen: v }),
				setXolacerPrimerSeen: (v) => set({ xolacerPrimerSeen: v }),
				shakeHintSeen: false,
				supportAudioIntroSeen: false,
				theme: "system",

				ventIntroSeen: false,
				xolacerPrimerSeen: false,

				...createAccountFlagsSlice(set),

				...createPlusOfferSlice(set),

				...createRatingsSlice(set),

				clearLastNotification: () => set({ lastNotification: null }),
				clearReplySeed: () => set({ replySeed: null }),
				hiddenProfileCards: [],
				isNewVersionAvailable: false,

				isVersionChecked: false,

				lastNotification: null,
				readByFire: false,
				readerTextSize: 18,
				readingMode: "classic",

				replySeed: null,
				setIsNewVersionAvailable: (v) => set({ isNewVersionAvailable: v }),
				setIsVersionChecked: (v) => set({ isVersionChecked: v }),
				setLastNotification: (n) => set({ lastNotification: n }),
				setReadByFire: (on) => set({ readByFire: on }),
				setReaderTextSize: (n) => set({ readerTextSize: n }),
				setReadingMode: (m) => set({ readingMode: m }),
				setReplySeed: (seed) => set({ replySeed: seed }),
				setTextureSetId: (id) => set({ textureSetId: id }),

				textureSetId: "flat",
				toggleProfileCard: (id) =>
					set((s) => ({
						hiddenProfileCards: s.hiddenProfileCards.includes(id)
							? s.hiddenProfileCards.filter((c) => c !== id)
							: [...s.hiddenProfileCards, id],
					})),
			}),
			{
				name: "xolace-app",
				onRehydrateStorage: () => (state) => {
					state?.noteReleaseRan(LATEST_RELEASE.id);
				},
				partialize: (s) => ({
					bridgeIntroSeen: s.bridgeIntroSeen,
					chatEnabledCached: s.chatEnabledCached,
					colorThemeId: s.colorThemeId,
					dictationUpsellSeen: s.dictationUpsellSeen,
					hiddenProfileCards: s.hiddenProfileCards,
					introSeen: s.introSeen,
					libraryIntroSeen: s.libraryIntroSeen,
					musicIntroSeen: s.musicIntroSeen,
					nightModeEnabled: s.nightModeEnabled,
					pendingEventPrompt: s.pendingEventPrompt,
					previousTheme: s.previousTheme,
					readByFire: s.readByFire,
					readerTextSize: s.readerTextSize,
					readingMode: s.readingMode,
					seenEventIds: s.seenEventIds,
					shakeHintSeen: s.shakeHintSeen,
					supportAudioIntroSeen: s.supportAudioIntroSeen,
					textureSetId: s.textureSetId,
					theme: s.theme,
					ventIntroSeen: s.ventIntroSeen,
					xolacerPrimerSeen: s.xolacerPrimerSeen,
					...accountFlagsPersistedKeys(s),
					...plusOfferPersistedKeys(s),
					...ratingsPersistedKeys(s),
				}),
				storage: createJSONStorage(() => zustandJSONStorage),
			}
		)
	)
);

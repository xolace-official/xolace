import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useAction, useConvex, useMutation } from "convex/react";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useReach } from "@/lib/connection/use-connection";
import { MINUTE_MS, queryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useCredits } from "@/lib/credits/use-credits";
import { playSoftPress } from "@/lib/haptics";
import {
	listenOf,
	trackComposerOpened,
	trackDraftAsked,
	trackFinished,
	trackPlayed,
	trackShorterPicked,
	trackWordsReused,
} from "@/lib/piece-analytics";
import {
	afterDraft,
	afterDrafted,
	afterPutBack,
	composedOf,
	type Provenance,
} from "./composed-model";
import { restartVisit, visitStarted } from "./composer-visit";
import { PIECES_COPY as C } from "./copy";
import {
	type DraftChoice,
	draftedField,
	draftTarget,
	lyricsForDraft,
	withDraft,
} from "./draft-model";
import { type MenuPlace, usePieceMenu } from "./menu/use-piece-menu";
import { useUtcMonthNow } from "./month-clock";
import type { Pieces } from "./pieces-data";
import {
	draftNotice,
	isBusy,
	notice,
	priceLine,
	priceToSend,
	type Quote,
} from "./pieces-model";
import { tapTime } from "./server-clock";
import { useComposerVisit } from "./use-composer-visit";
import { patchPieces, usePieceList } from "./use-piece-list";
import { useServerClock } from "./use-server-clock";
import {
	lyricsToSend,
	reuseWords,
	sectionsToSend,
	toggleLyrics,
} from "./words-model";
import {
	useComposerSlot,
	useComposing,
	useProvenance,
	useTwigSeeded,
	useUpdateWords,
} from "./words-store";

/**
 * A maker's pieces (#997): the list (`use-piece-list.ts`), the balance,
 * generate and a ready piece's signed link. The composer (`thread`) also gets failed (#998) and
 * refused (#999) cards and what clears them, the care sheet (#999),
 * whether staff paused Make (#1003), the lyrics and Draft for me (#1000),
 * and the plan the Sections sheet keeps (#1001). The words live in
 * `words-store.ts`, which the sheet shares, kept on the device until a
 * piece starts from them (#1008). A ready piece's ⋯ menu (#1007) acts from
 * wherever it sits (`place`; the player names its piece). Opened from a Kindling twig (#1010), the
 * composer drafts its words from the session's coded mood, links the piece
 * to the twig and goes back to the card once it starts; opened from a kit
 * being made (#1239), it starts from its "for when…" and goes back too. Only `pieces.*`
 * and the credit balance.
 */
export function usePieces({
	place,
	pieceId: focusedId,
}: {
	place: MenuPlace;
	pieceId?: Id<"pieces">;
}): Pieces {
	const thread = place === "thread";
	const convex = useConvex();
	const list = usePieceList(place, focusedId);
	// One state, whatever paused it (#1003); the server re-checks on every tap.
	// Asked again when the UTC month turns, and kept while that answer loads.
	const now = useUtcMonthNow();
	const paused = useStableQuery(
		api.pieces.pause.isPaused,
		thread ? { now } : "skip"
	);
	const credits = useCredits();
	// Convex queues a call made without a connection and sends it on
	// reconnect: generate and drafting wait for one instead (#1009).
	const reach = useReach();
	// The tap time goes on Xolace's clock, not the phone's (#1009).
	const offset = useServerClock(reach);
	// An action: the words are checked before anything is held (#999).
	const generate = useAction(api.pieces.make.generate);
	// Free, and never a generate: nothing is held or stored (#1000).
	const draftDescription = useAction(api.pieces.draft.description);
	const draftLyrics = useAction(api.pieces.draft.lyrics);
	// The card goes at once, offline too: the mutation waits for the server.
	const clear = useMutation(api.pieces.pieces.dismiss).withOptimisticUpdate(
		(store, { pieceId }) => {
			const cards = store.getQuery(api.pieces.pieces.thread, {});
			if (cards) {
				store.setQuery(
					api.pieces.pieces.thread,
					{},
					cards.filter((p) => p._id !== pieceId)
				);
			}
		}
	);
	const [sending, setSending] = useState(false);
	const [line, setLine] = useState<string | null>(null);
	const [care, setCare] = useState(false);
	const [quoted, setQuoted] = useState<Quote | null>(null);
	const words = useComposing("words");
	const madeFrom = useComposing("madeFrom");
	const menu = usePieceMenu(place);
	// Kept on the device until a piece starts from them (#1008).
	const { started: wordsStarted, update: updateWords } = useUpdateWords();
	const [drafting, setDrafting] = useState(false);
	const [draftingLyrics, setDraftingLyrics] = useState(false);
	const slot = useComposerSlot();
	const forKit = slot?.kind === "kit" || undefined;
	const twig = slot?.kind === "twig" ? slot.route.twig : null;
	const posthog = usePostHog();
	const { status: plusStatus } = usePlusEntitlement();
	// Where the words came from, for piece_started's flags (#1011).
	const provenance = useProvenance();
	useTwigOpening({
		changeProvenance: provenance.change,
		reach,
		setDrafting,
		setLine,
		twig,
		updateWords,
	});
	const shortNow =
		thread &&
		!isBusy(list.pieces) &&
		priceLine(words.lengthS, credits?.total, quoted, paused, reach).kind ===
			"short";
	useComposerVisit({
		active: thread,
		entry: entryOf(slot?.kind),
		quoted,
		short: shortNow ? (credits?.total ?? null) : null,
		words,
	});

	const setWords: Pieces["actions"]["setWords"] = (next) => {
		updateWords((s) => {
			const merged = { ...s.words, ...next };
			return {
				// A wiped description starts something new, not a remake.
				madeFrom: merged.description.trim() === "" ? null : s.madeFrom,
				picked: s.picked || next.lengthS !== undefined,
				words: merged,
			};
		});
		setLine(null);
	};

	const lyricsChip = (on: boolean) => {
		updateWords((s) => ({ words: toggleLyrics(s.words, on, s.picked) }));
		setLine(null);
	};

	// The chip's menu names what to draft (new lyrics, the written ones
	// finished, or the description polished); a single tap drafts `draftTarget`'s.
	const draft = async (choice?: DraftChoice) => {
		if (reach !== "reachable") {
			return;
		}
		const what = choice ? draftedField(choice) : draftTarget(words);
		const description = words.description.trim();
		trackDraftAsked(posthog, what);
		setDrafting(true);
		setDraftingLyrics(what === "lyrics");
		setLine(null);
		try {
			const result =
				what === "lyrics"
					? await draftLyrics({
							description,
							lengthS: words.lengthS,
							lyrics: lyricsForDraft(words, choice),
						})
					: await draftDescription({ description });
			if (result.outcome === "drafted") {
				updateWords((s) => ({ words: withDraft(s.words, what, result) }));
				provenance.change((p) => afterDrafted(p, what, result));
			}
			setLine(draftNotice(result));
			setCare(result.outcome === "crisis");
		} catch (e) {
			// The maker's words stay as they were.
			console.error("[pieces] draft failed:", e);
			setLine(draftNotice({ outcome: "kept" }));
		} finally {
			setDrafting(false);
			setDraftingLyrics(false);
		}
	};

	// "New" goes at once (#1005); the server sets it once, for the maker only.
	const markPlayed = useMutation(
		api.pieces.notice.markPlayed
	).withOptimisticUpdate((store, { pieceId }) => {
		const played = <T extends { _id: string; isNew?: boolean }>(p: T) =>
			p._id === pieceId ? { ...p, isNew: false } : p;
		patchPieces(store, (cards) => cards.map(played));
	});

	const dismiss: Pieces["actions"]["dismiss"] = (pieceId) => {
		clear({ pieceId }).catch((e: unknown) => {
			console.error("[pieces] dismiss failed:", e);
		});
	};

	const make = async () => {
		// Nothing held, charged or queued without a connection (#1009).
		if (reach !== "reachable") {
			return false;
		}
		const { description, lengthS } = words;
		// With a plan, its lines are the lyrics (#1001).
		const sections = sectionsToSend(words);
		const lyrics = sections ? undefined : lyricsToSend(words);
		setSending(true);
		setLine(null);
		try {
			const result = await generate({
				// Flags only, never words (#1011).
				composed: composedOf(provenance.read(), words),
				description: description.trim(),
				// Made for a kit (#1239): the piece says so, for its events.
				forKit,
				lengthS,
				lyrics,
				// Make again (#1007): its own piece, which remembers the one before.
				madeFrom: slot ? undefined : (madeFrom ?? undefined),
				price: priceToSend(lengthS, quoted),
				requestId: randomUUID(),
				sections,
				// The server refuses a tap that arrives over a minute late (#1009),
				// timed on its own clock so a phone set slow isn't refused.
				tappedAt: tapTime(Date.now(), offset),
				// Kindling's twig (#1010): the piece and the twig link both ways.
				twigId: twig ?? undefined,
			});
			setQuoted(
				result.outcome === "priceChanged"
					? { lengthS, price: result.price }
					: null
			);
			setLine(notice(result));
			setCare(result.outcome === "crisis");
			// Every other outcome keeps the words (#999).
			const started = result.outcome === "started";
			if (started) {
				visitStarted();
				provenance.forget();
				wordsStarted();
				// Back to the Kindling card, which says it's being made (#1010), or
				// to the kit it's for (#1239).
				if (slot && router.canGoBack()) {
					router.back();
				}
			}
			return started;
		} catch (e) {
			console.error("[pieces] generate failed:", e);
			setLine(C.tryAgain);
			return false;
		} finally {
			setSending(false);
		}
	};

	const reuse: Pieces["actions"]["reuse"] = (pieceId, card) => {
		const { ask, words: next } = reuseWords(words, card);
		const put = () => {
			// The card's length counts as picked: it's the one they chose.
			updateWords(() => ({ madeFrom: null, picked: true, words: next }));
			provenance.change(() => afterPutBack(next, true));
			trackWordsReused(posthog, pieceId);
			const reopened = restartVisit("use_these_words");
			if (reopened) {
				trackComposerOpened(posthog, reopened, plusStatus);
			}
			setLine(null);
			dismiss(pieceId);
		};
		if (!ask) {
			put();
			return;
		}
		Alert.alert(C.replace.title, undefined, [
			{ style: "cancel", text: C.replace.keep },
			{ onPress: put, style: "destructive", text: C.replace.replace },
		]);
	};

	return {
		actions: {
			clearNotice: () => setLine(null),
			closeCare: () => setCare(false),
			dismiss,
			draft,
			listened: (heard, piece, firstPlay) => {
				// The player has its own events (use-piece-player).
				const listen = listenOf(piece, thread ? "thread" : "list", firstPlay);
				if (heard === "played") {
					trackPlayed(posthog, listen);
				} else {
					trackFinished(posthog, listen);
				}
			},
			loadMore: list.loadMore,
			make,
			makeAgain: (piece) => {
				menu.makeAgain(piece);
				setLine(null);
			},
			openComposer: () => {
				playSoftPress();
				router.push("/pieces/compose");
			},
			// Talk's packs sheet, in credits, with Plus offered there (#1002).
			openCredits: () =>
				router.push({ params: { for: "piece" }, pathname: "/more-talk-time" }),
			openSections: () =>
				router.push({ params: slot?.route, pathname: "/pieces/sections" }),
			// The short line's shorter length (#1002), never switched for them.
			pickShorter: (lengthS) => {
				trackShorterPicked(posthog, words.lengthS, lengthS);
				setWords({ lengthS });
			},
			// The card fetches its link only on the first tap: that's a play,
			// so the piece isn't New any more (#1005).
			playable: (pieceId) => {
				markPlayed({ pieceId }).catch((e: unknown) => {
					console.error("[pieces] markPlayed failed:", e);
				});
				return convex.query(api.pieces.pieces.playable, {
					now: queryNow(MINUTE_MS),
					pieceId,
				});
			},
			remove: menu.remove,
			rename: menu.rename,
			reuse,
			setWords,
			toggleLyrics: lyricsChip,
		},
		state: {
			canLoadMore: list.canLoadMore,
			care,
			drafting,
			draftingLyrics,
			loadingMore: list.loadingMore,
			notice: line,
			paused,
			pieces: list.pieces,
			quoted,
			reach,
			sending,
			total: credits?.total,
			words,
		},
	};
}

const entryOf = (slot: "twig" | "kit" | undefined) => {
	if (slot === "twig") {
		return "kindling" as const;
	}
	return slot ?? ("make_tab" as const);
};

/**
 * Kindling's composer (#1010) opens with words drafted from the session's
 * coded mood, or the maker's own from a piece for this twig that failed or
 * was refused; free, from the daily drafts. Once per twig while the app
 * runs: after that the words are the maker's.
 */
function useTwigOpening({
	twig,
	reach,
	updateWords,
	changeProvenance,
	setDrafting,
	setLine,
}: {
	twig: Id<"path_steps"> | null;
	changeProvenance: (next: (p: Provenance) => Provenance) => void;
	reach: Pieces["state"]["reach"];
	updateWords: ReturnType<typeof useUpdateWords>["update"];
	setDrafting: (on: boolean) => void;
	setLine: (line: string | null) => void;
}) {
	const draftForTwig = useAction(api.pieces.kindling.draft);
	const seeded = useTwigSeeded(twig);
	const asked = useRef<string | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server (Convex) for a draft from the twig the composer opened from.
	useEffect(() => {
		if (!twig || seeded || reach !== "reachable" || asked.current === twig) {
			return;
		}
		asked.current = twig;
		const open = async () => {
			setDrafting(true);
			try {
				const result = await draftForTwig({ stepId: twig });
				updateWords((s) => {
					if (result.outcome === "again") {
						// Their own words, length, lyrics and plan, as they last sent them.
						const again = reuseWords(s.words, result.words).words;
						changeProvenance(() => afterPutBack(again, true));
						return { words: again };
					}
					// What the maker typed while it was on its way stays theirs.
					if (result.outcome === "drafted" && s.words.description === "") {
						changeProvenance((p) => afterDraft(p, "description", result.text));
						return { words: { ...s.words, description: result.text } };
					}
					return {};
				});
				// No offer, or no answer: the composer opens blank, saying nothing.
				setLine(result.outcome === "spent" ? draftNotice(result) : null);
			} catch (e) {
				asked.current = null;
				console.error("[pieces] twig draft failed:", e);
			} finally {
				setDrafting(false);
			}
		};
		open();
	}, [
		twig,
		seeded,
		reach,
		draftForTwig,
		updateWords,
		changeProvenance,
		setDrafting,
		setLine,
	]);
}

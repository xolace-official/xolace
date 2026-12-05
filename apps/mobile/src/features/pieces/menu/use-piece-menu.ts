import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import type { OptimisticLocalStore } from "convex/browser";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { Alert } from "react-native";
import { toast } from "@/components/shared/toast";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { LANDING } from "@/lib/landing";
import {
	trackComposerOpened,
	trackMakeAgainTapped,
} from "@/lib/piece-analytics";
import { afterPutBack } from "../composed-model";
import { restartVisit } from "../composer-visit";
import { PIECES_COPY as C } from "../copy";
import { makeAgain as wordsAgain } from "../words-model";
import { useComposing, useProvenance, useUpdateWords } from "../words-store";

type PieceId = Id<"pieces">;

/**
 * Where a ready piece's ⋯ menu sits (#1007): a card in "Your pieces", a
 * card in the composer's thread, or the full-screen player.
 */
export type MenuPlace = "list" | "thread" | "player";

/** What Make again takes from a ready piece's card: only what was asked. */
type AskedWords = Parameters<typeof wordsAgain<PieceId>>[1];

/** A change to both lists a ready piece shows in, at once, offline too. */
function patchLists(
	store: OptimisticLocalStore,
	change: <T extends { _id: PieceId }>(cards: T[]) => T[]
) {
	const listed = store.getQuery(api.pieces.pieces.mine, {});
	if (listed) {
		store.setQuery(api.pieces.pieces.mine, {}, change(listed));
	}
	const threaded = store.getQuery(api.pieces.pieces.thread, {});
	if (threaded) {
		store.setQuery(api.pieces.pieces.thread, {}, change(threaded));
	}
}

const leavePlayer = () =>
	router.canGoBack() ? router.back() : router.dismissTo(LANDING);

/**
 * A ready piece's ⋯ menu (#1007): Rename, Make again and Delete. Rename
 * and Delete show at once and wait for the server; a failure says so.
 * Make again fills the composer with what the maker asked for, asking
 * first if it holds other words, and opens it where the menu isn't in it.
 */
export function usePieceMenu(place: MenuPlace) {
	const words = useComposing("words");
	const { update: updateWords } = useUpdateWords();
	const posthog = usePostHog();
	const { status } = usePlusEntitlement();
	const provenance = useProvenance();
	const renameOn = useMutation(api.pieces.pieces.rename).withOptimisticUpdate(
		(store, { pieceId, title }) =>
			patchLists(store, (cards) =>
				cards.map((p) =>
					p._id === pieceId ? { ...p, title: title.trim() } : p
				)
			)
	);
	const removeOn = useMutation(api.pieces.pieces.remove).withOptimisticUpdate(
		(store, { pieceId }) =>
			patchLists(store, (cards) => cards.filter((p) => p._id !== pieceId))
	);

	const rename = (pieceId: PieceId, title: string) => {
		renameOn({ pieceId, title }).catch((e: unknown) => {
			console.error("[pieces] rename failed:", e);
			toast(C.tryAgain, { variant: "danger" });
		});
	};

	const remove = (pieceId: PieceId) => {
		const confirmed = () => {
			// The player has nothing left to play: it closes first.
			if (place === "player") {
				leavePlayer();
			}
			removeOn({ pieceId }).catch((e: unknown) => {
				console.error("[pieces] delete failed:", e);
				toast(C.tryAgain, { variant: "danger" });
			});
		};
		Alert.alert(C.delete.title, C.delete.body, [
			{ style: "cancel", text: C.delete.cancel },
			{ onPress: confirmed, style: "destructive", text: C.delete.confirm },
		]);
	};

	const makeAgain = (piece: AskedWords) => {
		const { ask, madeFrom, words: next } = wordsAgain(words, piece);
		trackMakeAgainTapped(posthog, piece._id);
		const put = () => {
			// The piece's length counts as picked: it's the one they chose.
			updateWords(() => ({ madeFrom, picked: true, words: next }));
			// Its words are what Make again put back, not a reuse (#1011).
			provenance.change(() => afterPutBack(next, false));
			const reopened = restartVisit("make_again");
			if (reopened) {
				trackComposerOpened(posthog, reopened, status);
			}
			if (place === "list") {
				router.push("/pieces/compose");
			} else if (place === "player") {
				// Back to the composer under the player, or in the player's place.
				router.dismissTo("/pieces/compose");
			}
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

	return { makeAgain, remove, rename };
}

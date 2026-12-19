import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import type { OptimisticLocalStore } from "convex/browser";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import type { MenuPlace } from "./menu/use-piece-menu";
import { listedSoFar } from "./piece-list-model";

type PieceId = Id<"pieces">;

/** The cards "Your pieces" asks for at a time. */
const PAGE = 20;

/**
 * The cards a place shows: "Your pieces" a page at a time, back to the
 * maker's first piece; the composer's thread (the newest, with failed and
 * refused cards); or the one piece the full-screen player's ⋯ menu acts on.
 */
export function usePieceList(place: MenuPlace, pieceId?: PieceId) {
	const { loadMore, results, status } = usePaginatedQuery(
		api.pieces.pieces.minePage,
		place === "list" ? {} : "skip",
		{ initialNumItems: PAGE }
	);
	const threaded = useQuery(
		api.pieces.pieces.thread,
		place === "thread" ? {} : "skip"
	);
	const playing = useQuery(
		api.pieces.pieces.card,
		place === "player" && pieceId ? { pieceId } : "skip"
	);
	// How many cards the list should hold: a page more each time its end nears.
	const [wanted, setWanted] = useState(PAGE);
	const list = listedSoFar(status, results, wanted);
	const { short } = list;
	// biome-ignore lint/plugin/no-unreasoned-effect: asks Convex for another page while the list is too short to fill the screen.
	useEffect(() => {
		if (short) {
			loadMore(PAGE);
		}
	}, [short, loadMore]);

	if (place === "list") {
		return {
			canLoadMore: list.canLoadMore,
			loadingMore: list.loadingMore,
			loadMore: () => setWanted(results.length + PAGE),
			pieces: list.pieces,
		};
	}
	return {
		...NOT_PAGED,
		pieces: place === "thread" ? threaded : onlyPiece(playing),
	};
}

/** The thread and the player hold all they show: nothing older to ask for. */
const NOT_PAGED = {
	canLoadMore: false,
	loadingMore: false,
	loadMore: () => undefined,
};

/** The player's piece as a list; one that's gone (deleted, or not the maker's) is an empty one. */
function onlyPiece<T>(piece: T | null | undefined) {
	if (piece === undefined) {
		return;
	}
	return piece ? [piece] : [];
}

/**
 * A change to a ready piece everywhere it shows, at once, offline too: every
 * loaded page of "Your pieces", the composer's thread and the player's card.
 */
export function patchPieces(
	store: OptimisticLocalStore,
	change: <T extends { _id: PieceId }>(cards: T[]) => T[]
) {
	const pages = store.getAllQueries(api.pieces.pieces.minePage);
	for (const { args, value } of pages) {
		if (value) {
			store.setQuery(api.pieces.pieces.minePage, args, {
				...value,
				page: change(value.page),
			});
		}
	}
	const threaded = store.getQuery(api.pieces.pieces.thread, {});
	if (threaded) {
		store.setQuery(api.pieces.pieces.thread, {}, change(threaded));
	}
	for (const { args, value } of store.getAllQueries(api.pieces.pieces.card)) {
		if (value) {
			store.setQuery(api.pieces.pieces.card, args, change([value])[0] ?? null);
		}
	}
}

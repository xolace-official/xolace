import { api } from "@xolace/backend/api";
import { SPECIALTIES } from "@xolace/backend/convex/lib/specialties";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useState } from "react";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { MAKE_KIT } from "../copy";
import { type AddableContent, exerciseName } from "../new-items";

const PIECES = 20;

export interface ContentRow {
	key: string;
	line?: string;
	name: string;
	/** A piece still being made: listed, not yet to add. */
	notReady?: boolean;
	/** What the item is called in the kit, when it isn't its name. */
	title?: string;
}

/** What there is of one kind to add, Xolace's or their own pieces: rows are undefined while they load. */
export function useContent(kind: AddableContent) {
	const [search, setSearch] = useState("");
	const words = search.trim();
	const exercises = useQuery(
		api.kits.make.exercises,
		kind === "exercise" ? {} : "skip"
	);
	const shelf = useQuery(
		api.library.entries.listEntries,
		kind === "read" ? {} : "skip"
	);
	const found = useStableQuery(
		api.library.search.searchEntries,
		kind === "read" && words !== "" ? { query: words } : "skip"
	);
	const pieces = usePaginatedQuery(
		api.pieces.pieces.minePage,
		kind === "piece" ? {} : "skip",
		{ initialNumItems: PIECES }
	);

	const rows = (): ContentRow[] | undefined => {
		switch (kind) {
			case "exercise":
				return exercises?.map((e) => ({
					key: e.title,
					line: MAKE_KIT.content.minutes(Math.ceil(e.minutes)),
					name: exerciseName(e.title),
				}));
			case "read":
				return (words === "" ? shelf : found)?.map((read) => ({
					key: read.slug,
					name: read.title,
				}));
			case "piece":
				return pieces.status === "LoadingFirstPage"
					? undefined
					: pieces.results.map((piece) => ({
							key: piece._id,
							...(piece.state === "ready"
								? {}
								: { line: MAKE_KIT.content.pieceMaking, notReady: true }),
							name: piece.title ?? piece.description,
							// Never the words it was made from, for whoever has the kit.
							title: piece.title ?? MAKE_KIT.defaults.piece.name,
						}));
			default:
				return SPECIALTIES.map((s) => ({
					key: s.slug,
					name: s.pickerLabel,
					title: MAKE_KIT.defaults.xolacer.name(s.label),
				}));
		}
	};
	return {
		loadMore: () => {
			if (pieces.status === "CanLoadMore") {
				pieces.loadMore(PIECES);
			}
		},
		rows: rows(),
		search,
		setSearch,
	};
}

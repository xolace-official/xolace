import { api } from "@xolace/backend/api";
import { SPECIALTIES } from "@xolace/backend/convex/lib/specialties";
import { useQuery } from "convex/react";
import { useState } from "react";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { MAKE_KIT } from "../copy";
import { type AddableContent, exerciseName } from "../new-items";

export interface ContentRow {
	key: string;
	line?: string;
	name: string;
	/** What the item is called in the kit, when it isn't its name. */
	title?: string;
}

/** What Xolace holds of one kind to add: rows are undefined while they load. */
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
			default:
				return SPECIALTIES.map((s) => ({
					key: s.slug,
					name: s.pickerLabel,
					title: MAKE_KIT.defaults.xolacer.name(s.label),
				}));
		}
	};
	return { rows: rows(), search, setSearch };
}

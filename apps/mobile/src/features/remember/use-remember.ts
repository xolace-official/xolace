import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import type { RememberScreenData } from "@/features/remember/remember-data";
import {
	type ForgetId,
	forgottenOf,
	type ItemId,
	moreOf,
	REFUSAL_COPY,
	refusalOf,
	sectionsOf,
} from "@/features/remember/remember-model";
import { useUndoForget } from "@/features/remember/use-undo-forget";
import { DAY_MS, HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import {
	useStablePaginatedQuery,
	useStableQuery,
} from "@/lib/convex/use-stable-query";

/** The items the screen asks for at a time. */
const PAGE = 50;

/**
 * The What Xolace remembers screen's data (#1080): its frame, their items a page at a time
 * (every one reachable, not only the newest hundred), its actions, its toasts.
 */
export function useRemember(): RememberScreenData {
	const overview = useStableQuery(api.memory.remember.overview, {
		now: useQueryNow(HOUR_MS),
	});
	// A day's step: a new `now` starts the list's paging over.
	const items = useStablePaginatedQuery(
		api.memory.remember.itemsPage,
		{ now: useQueryNow(DAY_MS) },
		{ initialNumItems: PAGE }
	);
	const never = useQuery(api.memory.remember.doNotRecord);
	const confirm = useMutation(api.memory.remember.confirm);
	const decline = useMutation(api.memory.remember.decline);
	const correct = useMutation(api.memory.remember.correct);
	const forget = useMutation(api.memory.remember.forget);
	const undoForget = useUndoForget();
	const clearDoNotRecord = useMutation(api.memory.remember.clearDoNotRecord);
	const [open, setOpen] = useState<ItemId | null>(null);
	const [editing, setEditing] = useState<ItemId | null>(null);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);

	/** Runs one action; a refusal says why, and the row stays as it was. */
	const run = async (work: () => Promise<unknown>): Promise<boolean> => {
		if (busy) {
			return false;
		}
		setBusy(true);
		try {
			await work();
			return true;
		} catch (error) {
			toast(REFUSAL_COPY[refusalOf(error)], { variant: "warning" });
			return false;
		} finally {
			setBusy(false);
		}
	};

	const stopEditing = () => {
		setEditing(null);
		setDraft("");
	};
	const close = () => {
		setOpen(null);
		stopEditing();
	};

	const undo = async (forgetId: ForgetId) => {
		await run(() => undoForget(forgetId));
	};

	return {
		actions: {
			cancelCorrect: stopEditing,
			clearDoNotRecord: async (entryId) => {
				if (await run(() => clearDoNotRecord({ entryId }))) {
					toast(C.toast.cleared, { variant: "success" });
				}
			},
			confirm: async (itemId) => {
				if (await run(() => confirm({ itemId }))) {
					close();
				}
			},
			decline: async (itemId) => {
				if (await run(() => decline({ itemId }))) {
					close();
				}
			},
			forget: async (itemId) => {
				await run(async () => {
					const { forgetId } = await forget({ itemId });
					close();
					toast(C.toast.forgotten, {
						action: { label: C.actions.undo, onPress: () => undo(forgetId) },
					});
				});
			},
			loadMore: () => items.loadMore(PAGE),
			openPrivacy: () => router.push("/settings/data"),
			openTopic: () => router.push("/remember-topic"),
			saveCorrect: async () => {
				const itemId = editing;
				if (!itemId) {
					return;
				}
				if (await run(() => correct({ itemId, text: draft }))) {
					close();
					toast(C.toast.corrected, { variant: "success" });
				}
			},
			setDraft,
			startCorrect: (itemId, text) => {
				setOpen(itemId);
				setEditing(itemId);
				setDraft(text);
			},
			toggle: (itemId) => {
				setEditing(null);
				setOpen((was) => (was === itemId ? null : itemId));
			},
			undo,
		},
		state: {
			busy,
			draft,
			editing,
			list:
				overview && never && items.status !== "LoadingFirstPage"
					? {
							doNotRecord: never,
							forgotten: forgottenOf(overview.forgotten, Date.now()),
							more: moreOf(items.status),
							personalMemory: overview.personalMemory,
							sections: sectionsOf(items.results),
						}
					: undefined,
			open,
		},
	};
}

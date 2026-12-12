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
	REFUSAL_COPY,
	refusalOf,
	sectionsOf,
} from "@/features/remember/remember-model";

/** The What Xolace remembers screen's data (#1080): its one read, its actions, its toasts. */
export function useRemember(): RememberScreenData {
	const list = useQuery(api.memory.remember.list);
	const never = useQuery(api.memory.remember.doNotRecord);
	const confirm = useMutation(api.memory.remember.confirm);
	const decline = useMutation(api.memory.remember.decline);
	const correct = useMutation(api.memory.remember.correct);
	const forget = useMutation(api.memory.remember.forget);
	const undoForget = useMutation(api.memory.remember.undoForget);
	const clearNever = useMutation(api.memory.remember.clearDoNotRecord);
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
		await run(async () => {
			const back = await undoForget({ forgetId });
			toast(back ? C.toast.undone : C.toast.tooLate, {
				variant: back ? "success" : "warning",
			});
		});
	};

	return {
		actions: {
			cancelCorrect: stopEditing,
			clearNever: async (entryId) => {
				if (await run(() => clearNever({ entryId }))) {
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
			list: list &&
				never && {
					forgotten: forgottenOf(list.forgotten, Date.now()),
					never,
					personalMemory: list.personalMemory,
					sections: sectionsOf(list.items),
				},
			open,
		},
	};
}

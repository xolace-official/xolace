import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import type { RememberScreenData } from "@/features/remember/remember-data";
import {
	daysToUndo,
	type ForgetId,
	type ItemId,
	type Refusal,
	refusalOf,
	sectionsOf,
} from "@/features/remember/remember-model";

const REFUSED: Record<Refusal, string> = {
	failed: C.toast.failed,
	gone: C.toast.gone,
	refused: C.toast.refused,
};

/** The What Xolace remembers screen's data (#1080): its one read, its actions, its toasts. */
export function useRemember(): RememberScreenData {
	const list = useQuery(api.memory.remember.list);
	const confirm = useMutation(api.memory.remember.confirm);
	const decline = useMutation(api.memory.remember.decline);
	const correct = useMutation(api.memory.remember.correct);
	const forget = useMutation(api.memory.remember.forget);
	const undoForget = useMutation(api.memory.remember.undoForget);
	const [open, setOpen] = useState<ItemId | null>(null);
	const [editing, setEditing] = useState<ItemId | null>(null);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);

	/** Runs one action; a refusal says why, and the row stays as it was. */
	const run = async (work: () => Promise<void>): Promise<boolean> => {
		if (busy) {
			return false;
		}
		setBusy(true);
		try {
			await work();
			return true;
		} catch (error) {
			toast(REFUSED[refusalOf(error)], { variant: "warning" });
			return false;
		} finally {
			setBusy(false);
		}
	};

	const close = () => {
		setOpen(null);
		setEditing(null);
		setDraft("");
	};

	const undo = (forgetId: ForgetId) => {
		run(async () => {
			const back = await undoForget({ forgetId });
			toast(back ? C.toast.undone : C.toast.tooLate, {
				variant: back ? "success" : "warning",
			});
		}).catch(() => undefined);
	};

	const now = Date.now();
	return {
		actions: {
			cancelCorrect: () => {
				setEditing(null);
				setDraft("");
			},
			confirm: (itemId) => {
				run(() => confirm({ itemId }).then(close)).catch(() => undefined);
			},
			decline: (itemId) => {
				run(() => decline({ itemId }).then(close)).catch(() => undefined);
			},
			forget: (itemId) => {
				run(async () => {
					const { forgetId } = await forget({ itemId });
					close();
					toast(C.toast.forgotten, {
						action: { label: C.actions.undo, onPress: () => undo(forgetId) },
					});
				}).catch(() => undefined);
			},
			openPrivacy: () => router.push("/settings/data"),
			saveCorrect: () => {
				const itemId = editing;
				if (!itemId) {
					return;
				}
				run(async () => {
					await correct({ itemId, text: draft });
					close();
					toast(C.toast.corrected, { variant: "success" });
				}).catch(() => undefined);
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
			list: list && {
				forgotten: list.forgotten.map((f) => ({
					daysLeft: C.forgotten.daysLeft(daysToUndo(f.purgeAt, now)),
					id: f.id,
					text: f.text,
				})),
				personalMemory: list.personalMemory,
				sections: sectionsOf(list.items),
			},
			open,
		},
	};
}

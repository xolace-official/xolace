import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import {
	chosenOf,
	type ItemId,
	REFUSAL_COPY,
	refusalOf,
} from "@/features/remember/remember-model";
import type { TopicScreenData } from "@/features/remember/topic/topic-data";

/**
 * Forget a topic's data (#1081): the preview is read only once they ask, and confirm forgets
 * exactly the items it showed, less the unticked ones. Then back to the list, with Undo.
 */
export function useForgetTopic(): TopicScreenData {
	const [draft, setDraftText] = useState("");
	const [asked, setAsked] = useState<string | null>(null);
	const [unticked, setUnticked] = useState<ReadonlySet<ItemId>>(new Set());
	const [busy, setBusy] = useState(false);
	const read = useQuery(
		api.memory.remember.previewTopic,
		asked === null ? "skip" : { text: asked }
	);
	const forgetTopic = useMutation(api.memory.remember.forgetTopic);
	const undoForget = useMutation(api.memory.remember.undoForget);

	const preview =
		asked === null
			? null
			: read && {
					items: read.items.map((i) => ({
						id: i.id,
						markLabel: C.marks[i.mark],
						text: i.text,
					})),
					topic: read.topic,
				};

	const confirm = async () => {
		if (busy || !preview || asked === null) {
			return;
		}
		setBusy(true);
		try {
			const { forgetId } = await forgetTopic({
				itemIds: chosenOf(preview.items, unticked),
				text: asked,
			});
			router.back();
			if (forgetId) {
				toast(C.toast.forgotten, {
					action: {
						label: C.actions.undo,
						onPress: async () => {
							const back = await undoForget({ forgetId }).catch(() => false);
							toast(back ? C.toast.undone : C.toast.tooLate, {
								variant: back ? "success" : "warning",
							});
						},
					},
				});
			} else {
				toast(C.toast.neverLearn, { variant: "success" });
			}
		} catch (error) {
			toast(REFUSAL_COPY[refusalOf(error)], { variant: "warning" });
		} finally {
			setBusy(false);
		}
	};

	return {
		actions: {
			confirm,
			setDraft: (text) => {
				setDraftText(text);
				setAsked(null);
				setUnticked(new Set());
			},
			showPreview: () => setAsked(draft.trim()),
			toggle: (id) =>
				setUnticked((was) => {
					const next = new Set(was);
					if (!next.delete(id)) {
						next.add(id);
					}
					return next;
				}),
		},
		state: { busy, draft, preview, unticked },
	};
}

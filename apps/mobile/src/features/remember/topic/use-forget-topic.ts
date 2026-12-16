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
	reachNoteOf,
	refusalOf,
	topicPreviewOf,
} from "@/features/remember/remember-model";
import type { ForgetTopicScreenData } from "@/features/remember/topic/forget-topic-data";
import { useUndoForget } from "@/features/remember/use-undo-forget";
import { useReach } from "@/lib/connection/use-connection";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";

/**
 * Forget a topic's data (#1081): the preview is read only once they ask, and confirm forgets
 * exactly the items it showed, less the unticked ones. Then back to the list, with Undo.
 */
export function useForgetTopic(): ForgetTopicScreenData {
	const [draft, setDraftText] = useState("");
	const [asked, setAsked] = useState<string | null>(null);
	const [unticked, setUnticked] = useState<ReadonlySet<ItemId>>(new Set());
	const [busy, setBusy] = useState(false);
	const now = useQueryNow(HOUR_MS);
	const previewed = useQuery(
		api.memory.remember.previewTopic,
		asked === null ? "skip" : { now, text: asked }
	);
	const forgetTopic = useMutation(api.memory.remember.forgetTopic);
	const undoForget = useUndoForget();
	// The screen says offline itself, so the root banner stands down while it shows.
	useClaimOfflineMessage();
	const reachNote = reachNoteOf(useReach());

	const preview =
		asked === null ? null : previewed && topicPreviewOf(previewed);

	const confirm = async () => {
		if (busy || reachNote || !preview || asked === null) {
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
						onPress: () =>
							undoForget(forgetId).catch((error: unknown) =>
								toast(REFUSAL_COPY[refusalOf(error)], { variant: "warning" })
							),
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
		state: { busy, draft, preview, reachNote, unticked },
	};
}

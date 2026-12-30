import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router, useNavigation } from "expo-router";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { DAY_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { playAffirmativePress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { EDIT_ITEM } from "./copy";
import type { EditItemScreenData } from "./edit-item-data";
import {
	correction,
	type EditItemState,
	editRefusal,
	itemToEdit,
} from "./edit-item-model";

/**
 * Putting one item of their copy in their own words (#1243), through memory's
 * correction: it stays the kit's item, and an update leaves their words alone.
 */
export function useEditItem({
	itemKey,
	kitId,
}: {
	itemKey: string;
	kitId: string;
}): EditItemScreenData {
	// Stable: a new `now` must not blank the form over the words being typed.
	const page = useStableQuery(api.kits.page.get, {
		kitId,
		now: useQueryNow(DAY_MS),
	});
	const correct = useMutation(api.memory.remember.correct);
	const saving = useSingleFlight();
	const navigation = useNavigation();
	const found = itemToEdit(page, itemKey);

	const state = (): EditItemState => {
		if (found === undefined) {
			return { phase: "loading" };
		}
		return found
			? { item: found.item, kitId, phase: "ready", saving: saving.busy }
			: { phase: "closed" };
	};

	return {
		actions: {
			cancel: () => router.back(),
			save: (words) => {
				saving.run(async () => {
					if (!found) {
						return;
					}
					try {
						await correct({ itemId: found.toolId, ...correction(words) });
						toast(EDIT_ITEM.saved, { haptic: playAffirmativePress });
						// Swiped away meanwhile: back would close the page under it.
						onceInFront(navigation, router.back);
					} catch (error) {
						const refused = editRefusal(error);
						if (!refused) {
							captureException(error);
						}
						toast(refused ?? EDIT_ITEM.failed, {
							variant: refused ? "warning" : "danger",
						});
					}
				});
			},
		},
		state: state(),
	};
}

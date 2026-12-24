import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { router, useNavigation } from "expo-router";
import { toast } from "@/components/shared/toast";
import { playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "../copy";
import type { KitPageState } from "../kit-page-data";
import { KIT_BLOCK } from "./copy";

type Answer = FunctionReturnType<
	(typeof api.kits.blocks)["block" | "unblock" | "undo"]
>;

/** What it answered once done, or null; says why when it wasn't. */
async function went<A extends Answer>(
	call: Promise<A>
): Promise<Extract<A, { ok: true }> | null> {
	const result = await call.catch((error: unknown) => {
		captureException(error);
		return null;
	});
	if (!result) {
		toast(KIT_BLOCK.failed, { variant: "danger" });
	} else if (!result.ok) {
		toast(result.code === "closed" ? KIT_PAGE.closed : KIT_BLOCK.refused, {
			variant: "warning",
		});
	}
	return result?.ok ? (result as Extract<A, { ok: true }>) : null;
}

/**
 * Blocking who made the kit on the page, and back (#1253). Blocked, a kit they
 * never added has nothing left to show, so its page closes; the toast's Undo
 * still works from wherever that leaves them. Undo takes back that one block;
 * Unblock lifts all of it, blocks from the maker's other kits too. Nothing of it
 * is sent to PostHog.
 */
export function useBlockMaker(
	kit: { kitId: string } | { shareId: string },
	page: KitPageState
) {
	const block = useMutation(api.kits.blocks.block);
	const unblock = useMutation(api.kits.blocks.unblock);
	const undo = useMutation(api.kits.blocks.undo);
	const { run } = useSingleFlight();
	const navigation = useNavigation();

	const ready = page.phase === "ready" ? page : null;
	const name = ready?.makerBlock?.name;
	const hasCopy = Boolean(ready?.installed);

	const unblockMaker = () =>
		run(async () => {
			if (await went(unblock(kit))) {
				toast(KIT_BLOCK.unblocked(name), { haptic: playSoftPress });
			}
		});

	const undoBlock = (undoId: string) =>
		run(async () => {
			if (await went(undo({ undoId }))) {
				toast(KIT_BLOCK.undoDone, { haptic: playSoftPress });
			}
		});

	const blockMaker = () =>
		run(async () => {
			const blocked = name && (await went(block(kit)));
			if (!blocked) {
				return;
			}
			const { undoId } = blocked;
			toast(KIT_BLOCK.done(name), {
				// Blocked already, from another phone: this did nothing to take back.
				action: undoId
					? { label: KIT_BLOCK.undo, onPress: () => undoBlock(undoId) }
					: undefined,
				haptic: playSoftPress,
			});
			// Swiped away meanwhile: back would close the screen under it.
			if (!hasCopy && navigation.isFocused() && router.canGoBack()) {
				router.back();
			}
		});

	return { blockMaker, unblockMaker };
}

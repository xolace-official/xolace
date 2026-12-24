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

type Result = FunctionReturnType<typeof api.kits.blocks.block>;

/** Whether it was done; says why when it wasn't. */
async function went(call: Promise<Result>): Promise<boolean> {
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
	return result?.ok === true;
}

/**
 * Blocking who made the kit on the page, and back (#1253). Blocked, a kit they
 * never added has nothing left to show, so its page closes; the toast's Undo
 * still works from wherever that leaves them. Nothing of it is sent to PostHog.
 */
export function useBlockMaker(
	kit: { kitId: string } | { shareId: string },
	page: KitPageState
) {
	const block = useMutation(api.kits.blocks.block);
	const unblock = useMutation(api.kits.blocks.unblock);
	const { run } = useSingleFlight();
	const navigation = useNavigation();

	const ready = page.phase === "ready" ? page : null;
	const name = ready?.makerBlock?.name;
	const hasCopy = Boolean(ready?.installed);

	const unblockMaker = () =>
		run(async () => {
			if (await went(unblock(kit))) {
				toast(KIT_BLOCK.undone(name), { haptic: playSoftPress });
			}
		});

	const blockMaker = () =>
		run(async () => {
			if (!(name && (await went(block(kit))))) {
				return;
			}
			toast(KIT_BLOCK.done(name), {
				action: { label: KIT_BLOCK.undo, onPress: unblockMaker },
				haptic: playSoftPress,
			});
			// Swiped away meanwhile: back would close the screen under it.
			if (!hasCopy && navigation.isFocused() && router.canGoBack()) {
				router.back();
			}
		});

	return { blockMaker, unblockMaker };
}

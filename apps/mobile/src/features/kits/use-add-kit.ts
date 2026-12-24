import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { toast } from "@/components/shared/toast";
import { playAffirmativePress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "./copy";

type AddResult = FunctionReturnType<typeof api.kits.install.add>;

function toastAdded(result: AddResult, viewYourKits: () => void) {
	if (!result.ok) {
		// Blocked since the page opened, it reads as gone, as its page then does.
		const gone = result.code === "closed" || result.code === "blocked";
		toast(gone ? KIT_PAGE.closed : KIT_PAGE.add.failed, { variant: "warning" });
		return;
	}
	toast(result.existing ? KIT_PAGE.add.already : KIT_PAGE.add.added, {
		action: { label: KIT_PAGE.add.view, onPress: viewYourKits },
		haptic: playAffirmativePress,
	});
}

/** Adds a kit, from its page or its card's peek, and says how it went. */
export function useAddKit(viewYourKits: () => void) {
	const addKit = useMutation(api.kits.install.add);
	const adding = useSingleFlight();
	return (args: FunctionArgs<typeof api.kits.install.add>) =>
		adding.run(async () => {
			try {
				toastAdded(await addKit(args), viewYourKits);
			} catch {
				toast(KIT_PAGE.add.failed, { variant: "danger" });
			}
		});
}

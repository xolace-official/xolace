import { useRootNavigationState } from "expo-router";
import { useEffect, useState } from "react";
import { useOtaUpdate } from "@/helpers/hooks/use-ota-update";
import { useVersionCheck } from "@/helpers/hooks/use-version-check";
import { sendRoute } from "@/lib/navigation-gate";
import { useAppStore } from "@/store/store";
import { mayPresent, type UpdateMode } from "./update-model";

export function useUpdatePrompt({
	gateLoading,
	presented,
	revealed,
}: {
	gateLoading: boolean;
	presented: boolean;
	revealed: boolean;
}) {
	// The hook throws rather than return no state; `key` is what's missing until it's ready.
	const navigationReady = Boolean(useRootNavigationState().key);
	const setIsVersionChecked = useAppStore((s) => s.setIsVersionChecked);
	const setIsNewVersionAvailable = useAppStore(
		(s) => s.setIsNewVersionAvailable
	);
	const isVersionChecked = useAppStore((s) => s.isVersionChecked);
	const isNewVersionAvailable = useAppStore((s) => s.isNewVersionAvailable);
	const [pending, setPending] = useState<UpdateMode | null>(null);

	useVersionCheck({
		onVersionChecked: (isNew) => {
			setIsVersionChecked(true);
			setIsNewVersionAvailable(isNew);
			if (isNew) {
				setPending("new-version");
			}
		},
	});
	useOtaUpdate({
		isNewVersionAvailable,
		isVersionChecked,
		onUpdateReady: () => setPending("ota-update"),
	});

	// biome-ignore lint/plugin/no-unreasoned-effect: sends the update notice through the navigation gate once it may present.
	useEffect(() => {
		const ready = {
			gateLoading,
			navigationReady,
			pending,
			presented,
			revealed,
		};
		if (!mayPresent(ready)) {
			return;
		}
		// `revealed` waits for unlock, but the app can lock before this effect runs (#1140).
		// The notice stays pending until it really opens, so one a later route replaced
		// while held is sent again once revealed.
		sendRoute({
			action: "push",
			href: { params: { mode: ready.pending }, pathname: "/update" },
			onOpen: () => setPending(null),
		});
	}, [gateLoading, navigationReady, pending, presented, revealed]);
}

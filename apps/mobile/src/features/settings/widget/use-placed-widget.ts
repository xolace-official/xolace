import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import type { Placed } from "@/features/settings/widget/widget-setup-model";
import { isAnyWidgetPlaced } from "@/modules/widget-info";

/**
 * Is a Xolace widget placed? Asked each time the screen comes into focus and
 * each time the app comes back to the foreground (someone who just added one
 * from the home screen comes back to an answer that says so). Undefined until
 * the device first answers; a build without the module answers no.
 */
export function usePlacedWidget(): Placed {
	const [placed, setPlaced] = useState<Placed>(undefined);
	const active = useAppActive();
	const focused = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the native widget store whether a widget is placed each time the screen is focused with the app in front.
	useEffect(() => {
		if (!(active && focused)) {
			return;
		}
		let live = true;
		isAnyWidgetPlaced()
			.then((answer) => {
				if (live) {
					setPlaced(answer);
				}
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, [active, focused]);
	return placed;
}

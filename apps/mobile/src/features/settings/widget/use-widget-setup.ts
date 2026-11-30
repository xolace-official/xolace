import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { WIDGET_SETUP_COPY as C } from "@/features/settings/widget/copy";
import { usePlacedWidget } from "@/features/settings/widget/use-placed-widget";
import type { WidgetSetup } from "@/features/settings/widget/widget-setup-data";
import { widgetSetupView } from "@/features/settings/widget/widget-setup-model";
import { canRequestPin, requestPinWidget } from "@/modules/widget-info";

const PLATFORM = process.env.EXPO_OS === "android" ? "android" : "ios";

export function useWidgetSetup(): WidgetSetup {
	const placed = usePlacedWidget();
	// The launcher's support doesn't change while the page is open.
	const [canPin] = useState(canRequestPin);
	const posthog = usePostHog();

	const pin = async () => {
		let opened = false;
		try {
			opened = await requestPinWidget();
		} catch {
			opened = false;
		}
		posthog.capture("widget_pin_requested", { opened });
		if (!opened) {
			toast(C.add.cantOpen, { variant: "warning" });
		}
	};

	return {
		actions: {
			pin: () => {
				pin().catch(() => undefined);
			},
		},
		state: { view: widgetSetupView({ canPin, placed, platform: PLATFORM }) },
	};
}

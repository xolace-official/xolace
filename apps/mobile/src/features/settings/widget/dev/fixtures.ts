import type { WidgetSetup } from "@/features/settings/widget/widget-setup-data";
import { widgetSetupView } from "@/features/settings/widget/widget-setup-model";

export const WIDGET_SETUP_ACTIONS: WidgetSetup["actions"] = {
	pin: () => undefined,
};

export const SETUP_IOS: WidgetSetup["state"] = {
	view: widgetSetupView({ canPin: false, placed: false, platform: "ios" }),
};

export const SETUP_IOS_PLACED: WidgetSetup["state"] = {
	view: widgetSetupView({ canPin: false, placed: true, platform: "ios" }),
};

export const SETUP_ANDROID_PIN: WidgetSetup["state"] = {
	view: widgetSetupView({ canPin: true, placed: false, platform: "android" }),
};

export const SETUP_ANDROID_STEPS: WidgetSetup["state"] = {
	view: widgetSetupView({ canPin: false, placed: false, platform: "android" }),
};

export const SETUP_ANDROID_PLACED: WidgetSetup["state"] = {
	view: widgetSetupView({ canPin: true, placed: true, platform: "android" }),
};

export const SETUP_IOS_16: WidgetSetup["state"] = {
	view: widgetSetupView({
		canPin: false,
		placed: false,
		platform: "ios",
		supported: false,
	}),
};

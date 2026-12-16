import { Platform } from "react-native";

export const UPDATE_COPY = {
	"new-version": {
		description:
			"A newer version is available on the App Store. Update to get the latest features and improvements.",
		later: "Later",
		primaryLabel: "Download Now",
		title: "New Version Available",
	},
	"ota-update": {
		description:
			"New updates are ready. They'll apply automatically the next time you open the app.",
		later: null,
		primaryLabel: "Got it",
		title: "Update Ready",
	},
} as const;

// Platform.select is inlined at build time, so neither binary names the other's store.
const STORE_NAME = Platform.select({
	android: "Google Play",
	default: "the App Store",
	ios: "the App Store",
});

export const REQUIRED_UPDATE_COPY = {
	description: `This version of Xolace isn't supported anymore. Update from ${STORE_NAME} to keep going. Everything you've shared is safe and will be here when you're back.`,
	needHelp: "Need help now?",
	needHelpHint: "Opens crisis lines for your country.",
	primaryLabel: "Update now",
	title: "Update to continue",
} as const;

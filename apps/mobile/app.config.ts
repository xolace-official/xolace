import type { ConfigContext, ExpoConfig } from "expo/config";
import { NATIVE_SPLASH } from "./native-splash.ts";
import { assertProductionEnvironment } from "./release/production-guard.ts";
import { APP_SCHEME } from "./src/lib/app-scheme.ts";
import {
	QUICK_ACTION_WIDGET_CONFIGURATION,
	XOLACE_WIDGET_CONFIGURATION,
} from "./src/lib/widgets/widget-configuration.ts";
import {
	QUICK_ACTION_WIDGET_KIND,
	XOLACE_WIDGET_KIND,
} from "./src/lib/widgets/widget-kind.ts";

function requireEnv(name: string, value: string | undefined): string {
	if (!value) {
		if (process.env.EAS_BUILD === "true" || process.env.CI === "true") {
			throw new Error(`Missing required environment variable: ${name}`);
		}
		console.warn(
			`[app.config] ${name} is missing — run \`eas env:pull <environment>\` to populate .env.local`
		);
		return "";
	}
	return value;
}

const IS_DEV = process.env.APP_VARIANT === "development";
const IS_PREVIEW = process.env.APP_VARIANT === "preview";
// The `e2e` build profile (eas.json): a Release simulator build for the E2E suite.
const IS_E2E = process.env.EXPO_PUBLIC_E2E === "1";

// Read here as in src/lib/chat-v1.ts, which this file can't import.
const HAS_CHAT_V1 = process.env.EXPO_PUBLIC_CHAT_V1 === "1";

assertProductionEnvironment();

const getUniqueIdentifier = () => {
	if (IS_DEV) {
		return "com.xolaceincorg.xolace.dev";
	}

	if (IS_PREVIEW) {
		return "com.xolaceincorg.xolace.preview";
	}

	return "com.xolaceincorg.xolace";
};

const getAppName = () => {
	if (IS_DEV) {
		return "Xolace (Dev)";
	}

	if (IS_PREVIEW) {
		return "Xolace (Preview)";
	}

	return "Xolace";
};

// EAS gets the file from the GOOGLE_SERVICES_JSON file env var: the release
// workflow uploads a clean checkout, which has none of the gitignored copies.
// Local builds fall back to those copies in apps/mobile.
const getGoogleServicesPath = () => {
	if (process.env.GOOGLE_SERVICES_JSON) {
		return process.env.GOOGLE_SERVICES_JSON;
	}

	if (IS_DEV) {
		return "./google-services.json";
	}

	if (IS_PREVIEW) {
		return "./google-services-preview/google-services.json";
	}

	return "./google-services.json";
};

// The public site Lantern shares link to (src/features/lantern/lantern-links.ts).
const SITE_HOSTS = ["www.xolaceinc.com", "xolaceinc.com"];

export default ({ config }: ConfigContext): ExpoConfig => ({
	...config,
	android: {
		adaptiveIcon: {
			backgroundColor: "#000000",
			backgroundImage: "./assets/images/android-icon-background.png",
			foregroundImage: "./assets/images/android-icon-foreground.png",
			monochromeImage: "./assets/images/android-icon-monochrome.png",
		},
		blockedPermissions: [
			"android.permission.READ_MEDIA_IMAGES",
			"android.permission.READ_MEDIA_VIDEO",
			"android.permission.ACTIVITY_RECOGNITION",
			"com.google.android.gms.permission.AD_ID",
			// Added by @config-plugins/react-native-webrtc; talks are audio only.
			"android.permission.CAMERA",
			"android.permission.SYSTEM_ALERT_WINDOW",
			// Added by expo-contacts; a kit's reach out slot only reads a picked contact.
			"android.permission.WRITE_CONTACTS",
			// Never block DETECT_SCREEN_CAPTURE: on API 34+ expo-screen-capture registers
			// its screenshot callback on every launch, listener or not, and throws without it.
		],
		googleServicesFile: getGoogleServicesPath(),
		// Lantern shares (`https://www.xolaceinc.com/lantern/<slug>`) open the
		// entry, gift links (`/gift/<code>`, #1027) the claim sheet. Verified
		// against the site's /.well-known/assetlinks.json.
		intentFilters: [
			{
				action: "VIEW",
				autoVerify: true,
				category: ["BROWSABLE", "DEFAULT"],
				data: SITE_HOSTS.flatMap((host) =>
					["/lantern", "/gift/"].map((pathPrefix) => ({
						host,
						pathPrefix,
						scheme: "https",
					}))
				),
			},
		],
		package: getUniqueIdentifier(),
		predictiveBackGestureEnabled: false,
	},
	experiments: {
		reactCompiler: true,
		typedRoutes: true,
	},
	extra: {
		EXPO_PUBLIC_CLERK_GOOGLE_ANDROID_CLIENT_ID: requireEnv(
			"EXPO_PUBLIC_CLERK_GOOGLE_ANDROID_CLIENT_ID",
			process.env.EXPO_PUBLIC_CLERK_GOOGLE_ANDROID_CLIENT_ID
		),
		EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID: requireEnv(
			"EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID",
			process.env.EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID
		),
		EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME: requireEnv(
			"EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME",
			process.env.EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME
		),
		EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID: requireEnv(
			"EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID",
			process.env.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID
		),
		eas: {
			projectId: "9b49d23b-d85c-48c9-84a4-db117b864dd3",
		},
		posthogHost: process.env.POSTHOG_HOST,
		posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN,
		revenueCat: {
			androidKey: process.env.REVENUECAT_ANDROID_KEY,
			androidTestKey: process.env.REVENUECAT_ANDROID_TEST_KEY,
			iosKey: process.env.REVENUECAT_IOS_KEY,
			iosTestKey: process.env.REVENUECAT_IOS_TEST_KEY,
		},
		router: {},
	},
	icon: "./assets/images/icon.png",
	ios: {
		// Universal Links for Lantern shares and gift links (#1027); the site's
		// /.well-known/apple-app-site-association names the paths.
		associatedDomains: SITE_HOSTS.map((host) => `applinks:${host}`),
		bundleIdentifier: getUniqueIdentifier(),
		icon: "./assets/xolace-app-v2.icon",
		infoPlist: {
			ITSAppUsesNonExemptEncryption: false,
			LSApplicationQueriesSchemes: [
				"tel",
				"mailto",
				"whatsapp",
				"instagram",
				"instagram-stories",
				"fb",
				"facebook-stories",
				"tg",
				"twitter",
			],
			NSPhotoLibraryAddUsageDescription:
				"Allow $(PRODUCT_NAME) to save quote images to your photos.",
			NSPhotoLibraryUsageDescription:
				"Allow $(PRODUCT_NAME) to access your photos.",
			// `orientation: "portrait"` only writes UISupportedInterfaceOrientations;
			// the ~ipad list kept all four, so iPad rotated. Portrait on iPad too.
			// Expo keeps this list only with `ios.requireFullScreen` (below).
			"UISupportedInterfaceOrientations~ipad": [
				"UIInterfaceOrientationPortrait",
				"UIInterfaceOrientationPortraitUpsideDown",
			],
		},
		privacyManifests: {
			NSPrivacyCollectedDataTypes: [
				{
					NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeEmailAddress",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType:
						"NSPrivacyCollectedDataTypeCustomerSupport",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType:
						"NSPrivacyCollectedDataTypeOtherUserContent",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeUserID",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
						"NSPrivacyCollectedDataTypePurposeAnalytics",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeDeviceID",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
						"NSPrivacyCollectedDataTypePurposeAnalytics",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType:
						"NSPrivacyCollectedDataTypeProductInteraction",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
						"NSPrivacyCollectedDataTypePurposeAnalytics",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeCrashData",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
				{
					NSPrivacyCollectedDataType:
						"NSPrivacyCollectedDataTypePerformanceData",
					NSPrivacyCollectedDataTypeLinked: true,
					NSPrivacyCollectedDataTypePurposes: [
						"NSPrivacyCollectedDataTypePurposeAppFunctionality",
						"NSPrivacyCollectedDataTypePurposeAnalytics",
					],
					NSPrivacyCollectedDataTypeTracking: false,
				},
			],
		},
		// Writes UIRequiresFullScreen. Without it Expo overwrites the ~ipad list
		// above with all four orientations (App Store validation: an iPad app
		// that isn't full screen must support every orientation). Apple
		// deprecated UIRequiresFullScreen in iPadOS 26; resizable windows ignore
		// it and the orientation list there.
		requireFullScreen: true,
		supportsTablet: true,
	},
	name: getAppName(),
	orientation: "portrait",
	owner: "xolace-inc-org",
	plugins: [
		"./plugins/with-eas-gradle-workers.js",
		[
			"expo-build-properties",
			{
				android: {
					// @livekit/react-native-webrtc 144.2.0 keeps `org.jni_zero.**`, but the
					// prefixed WebRTC SDK it ships renames it to `livekit.org.jni_zero`. R8 then
					// strips JniInit and release builds crash at launch in JNI_OnLoad.
					extraProguardRules: "-keep class livekit.org.jni_zero.** { *; }",
				},
				ios: {
					extraPods: [
						{ modular_headers: true, name: "GoogleUtilities" },
						{ modular_headers: true, name: "RecaptchaInterop" },
					],
				},
			},
		],
		"expo-router",
		["expo-splash-screen", NATIVE_SPLASH],
		[
			"expo-font",
			{
				fonts: [
					"./assets/fonts/Poppins-Regular.ttf",
					"./assets/fonts/Poppins-Medium.ttf",
					"./assets/fonts/Poppins-Bold.ttf",
					"./assets/fonts/Poppins-SemiBold.ttf",
				],
			},
		],
		// SQLCipher, for the chat database alone (features/chat/cache/chat-db.ts): a database opened
		// without a key, as kv-store's is, stays the plain file it was.
		["expo-sqlite", { useSQLCipher: true }],
		"@clerk/expo",
		"@clerk/expo-google-signin",
		"expo-secure-store",
		[
			"expo-local-authentication",
			{
				// Without it iOS offers only the passcode for the app lock.
				faceIDPermission: "Allow Xolace to use Face ID to unlock the app.",
			},
		],
		"expo-apple-authentication",
		[
			"expo-notifications",
			{
				// Bundling is the only way a custom sound reaches either platform. Basenames become
				// Android resource names, so they stay lowercase with no dots beyond the extension.
				sounds: [
					"./assets/sounds/notifications/reach.wav",
					"./assets/sounds/notifications/message.wav",
					"./assets/sounds/notifications/nudge.wav",
				],
			},
		],
		"expo-localization",
		[
			"expo-speech-recognition",
			{
				microphonePermission:
					"Allow Xolace to use the microphone to capture what you're feeling.",
				speechRecognitionPermission:
					"Allow Xolace to use speech recognition to transcribe your voice.",
			},
		],
		"expo-video",
		["expo-audio", { enableBackgroundPlayback: true }],
		"@livekit/react-native-expo-plugin",
		[
			"@config-plugins/react-native-webrtc",
			{
				microphonePermission:
					"Allow Xolace to use the microphone to capture what you're feeling.",
			},
		],
		"expo-asset",
		"expo-image",
		"expo-status-bar",
		"expo-web-browser",
		"expo-sharing",
		[
			// The home-screen widget (#950). The extension and the App Group follow each
			// variant's bundle id, so dev, preview and production never share widget data.
			"expo-widgets",
			{
				bundleIdentifier: `${getUniqueIdentifier()}.ExpoWidgetsTarget`,
				enableAndroid: true,
				groupIdentifier: `group.${getUniqueIdentifier()}`,
				widgets: [
					{
						android: {
							initialLayout: "src/lib/widgets/xolace-widget.android.tsx",
							minHeight: 110,
							minWidth: 110,
							resizeMode: "both",
							targetCellHeight: 2,
							targetCellWidth: 2,
						},
						description: "Your streak, and a way in to vent.",
						displayName: "Xolace",
						ios: {
							// Pinning (#956). WidgetKit offers it from iOS 17, and expo-widgets then
							// builds the kind for iOS 17+ only: iOS 16 gets no Xolace widget.
							configuration: XOLACE_WIDGET_CONFIGURATION,
							initialLayout: "src/lib/widgets/xolace-widget.ios.tsx",
							supportedFamilies: [
								"systemSmall",
								"systemMedium",
								"systemLarge",
								"accessoryCircular",
								"accessoryRectangular",
								"accessoryInline",
							],
						},
						name: XOLACE_WIDGET_KIND,
					},
					{
						// One tap to the action its settings pick (Talk by default). iOS only
						// for now: `android: null` keeps Glance from registering a provider
						// (leaving the key out still registers one, with no layout).
						android: null,
						description: "One tap to Talk, Vent, Sit or Check in.",
						displayName: "Quick action",
						ios: {
							configuration: QUICK_ACTION_WIDGET_CONFIGURATION,
							initialLayout: "src/lib/widgets/quick-action-widget.ios.tsx",
							supportedFamilies: [
								"systemSmall",
								"accessoryCircular",
								"accessoryRectangular",
							],
						},
						name: QUICK_ACTION_WIDGET_KIND,
					},
				],
			},
		],
		// After expo-widgets, which puts the app in the App Group. Only with Chat v1: a build without it
		// has no notification extension, and nothing new to sign.
		...(HAS_CHAT_V1
			? [
					[
						"./plugins/with-chat-notification-service.js",
						{
							bundleIdentifier: `${getUniqueIdentifier()}.NotificationService`,
							groupIdentifier: `group.${getUniqueIdentifier()}`,
							usesLocalServer: IS_DEV,
						},
					] satisfies [string, object],
				]
			: []),
		[
			"expo-contacts",
			{
				contactsPermission:
					"Allow $(PRODUCT_NAME) to open the contact you pick for a kit's reach out. Their number stays on your phone.",
			},
		],
		[
			"expo-media-library",
			{
				isAccessMediaLocationEnabled: false,
				photosPermission: "Allow $(PRODUCT_NAME) to access your photos.",
				savePhotosPermission:
					"Allow $(PRODUCT_NAME) to save quote images to your photos.",
			},
		],
		[
			"@sentry/react-native/expo",
			{
				organization: "xolace-inc",
				project: "react-native",
				url: "https://sentry.io/",
			},
		],
	],
	// Every variant: a native change gives a new runtime, so an OTA reaches
	// only builds with the native code it was built against.
	runtimeVersion: { policy: "fingerprint" },
	scheme: APP_SCHEME,
	slug: "xolace",
	updates: {
		url: "https://u.expo.dev/9b49d23b-d85c-48c9-84a4-db117b864dd3",
		// E2E builds never take an OTA, so the bundle under test is the one built.
		// Spread only there: a new key on every build would change prod's fingerprint.
		...(IS_E2E ? { enabled: false } : {}),
	},
	userInterfaceStyle: "automatic",
	version: "1.19.0",
	web: {
		favicon: "./assets/images/favicon.png",
		output: "static",
	},
});

// Chat v1's notifications (ADR 0020, docs/plan/chat-v1.md §7.3-7.4): on iOS the extension that shows
// a message's words, and what the app needs to answer Reply; on Android the service and the receiver
// that do the same. app.config.ts adds it only to builds with Chat v1, so the others have no
// extension, nothing new to sign, and expo-notifications' own service. The code is in
// modules/chat-push, where the fingerprint covers it; `ios/Shared` goes in the app and the extension.
const {
	copyFileSync,
	mkdirSync,
	readdirSync,
	rmSync,
	writeFileSync,
} = require("node:fs");
const path = require("node:path");
const {
	AndroidConfig,
	withAndroidManifest,
	withDangerousMod,
	withEntitlementsPlist,
	withInfoPlist,
	withXcodeProject,
} = require("expo/config-plugins");

const TARGET = "XolaceNotificationService";
const MODULE = path.dirname(
	require.resolve("../modules/chat-push/expo-module.config.json")
);
const SOURCES = ["Shared", "Extension"].map((folder) =>
	path.join(MODULE, "ios", folder)
);
const APP_GROUPS = "com.apple.security.application-groups";
const COMMUNICATION = "com.apple.developer.usernotifications.communication";
const MESSAGE_INTENT = "INSendMessageIntent";
// What expo-widgets builds its extension for, and Expo SDK 58 the app.
const DEPLOYMENT_TARGET = "16.4";

const swiftFiles = () =>
	SOURCES.flatMap((folder) =>
		readdirSync(folder)
			.filter((name) => name.endsWith(".swift"))
			.map((name) => path.join(folder, name))
	);

const plist = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries}
</dict>
</plist>
`;

/**
 * The whole of it: Xcode generates none. It would put its own build number over the one that EAS
 * writes here, or leave it out.
 */
const infoPlist = (config, { groupIdentifier, usesLocalServer }) =>
	plist(`	<key>CFBundleDevelopmentRegion</key>
	<string>$(DEVELOPMENT_LANGUAGE)</string>
	<key>CFBundleDisplayName</key>
	<string>Xolace</string>
	<key>CFBundleExecutable</key>
	<string>$(EXECUTABLE_NAME)</string>
	<key>CFBundleIdentifier</key>
	<string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>$(PRODUCT_NAME)</string>
	<key>CFBundlePackageType</key>
	<string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
	<key>CFBundleShortVersionString</key>
	<string>${config.version}</string>
	<key>CFBundleVersion</key>
	<string>${config.ios?.buildNumber ?? "1"}</string>
	<key>NSExtension</key>
	<dict>
		<key>NSExtensionPointIdentifier</key>
		<string>com.apple.usernotifications.service</string>
		<key>NSExtensionPrincipalClass</key>
		<string>$(PRODUCT_MODULE_NAME).NotificationService</string>
	</dict>
	<key>XolaceAppGroup</key>
	<string>${groupIdentifier}</string>${
		usesLocalServer
			? `
	<key>NSAppTransportSecurity</key>
	<dict>
		<key>NSAllowsLocalNetworking</key>
		<true/>
	</dict>`
			: ""
	}`);

const entitlements = ({ groupIdentifier }) =>
	plist(`	<key>${APP_GROUPS}</key>
	<array>
		<string>${groupIdentifier}</string>
	</array>`);

/** EAS signs only the extensions it is told of. */
function withEasExtension(config, { bundleIdentifier, groupIdentifier }) {
	const eas = config.extra?.eas;
	const ios = eas?.build?.experimental?.ios;
	const extension = {
		bundleIdentifier,
		entitlements: { [APP_GROUPS]: [groupIdentifier] },
		targetName: TARGET,
	};
	return {
		...config,
		extra: {
			...config.extra,
			eas: {
				...eas,
				build: {
					...eas?.build,
					experimental: {
						...eas?.build?.experimental,
						ios: {
							...ios,
							appExtensions: [...(ios?.appExtensions ?? []), extension],
						},
					},
				},
			},
		},
	};
}

const withFiles = (config, props) =>
	withDangerousMod(config, [
		"ios",
		(mod) => {
			const folder = path.join(mod.modRequest.platformProjectRoot, TARGET);
			rmSync(folder, { force: true, recursive: true });
			mkdirSync(folder, { recursive: true });
			for (const file of swiftFiles()) {
				copyFileSync(file, path.join(folder, path.basename(file)));
			}
			writeFileSync(path.join(folder, "Info.plist"), infoPlist(mod, props));
			writeFileSync(
				path.join(folder, `${TARGET}.entitlements`),
				entitlements(props)
			);
			return mod;
		},
	]);

/** Adds the target to an Xcode project (`xcode`'s), once. */
function addExtension(project, { bundleIdentifier }) {
	// `addTarget` writes the name in quotes.
	if (project.pbxTargetByName(`"${TARGET}"`)) {
		return;
	}
	// `addTarget` makes the app wait for the extension only where these are there already.
	const { objects } = project.hash.project;
	objects.PBXTargetDependency ??= {};
	objects.PBXContainerItemProxy ??= {};

	const target = project.addTarget(
		TARGET,
		"app_extension",
		TARGET,
		bundleIdentifier
	);
	const group = project.addPbxGroup([], TARGET, TARGET);
	const { firstProject } = project.getFirstProject();
	project.addToPbxGroup(group.uuid, firstProject.mainGroup);
	project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", target.uuid);
	project.addBuildPhase(
		[],
		"PBXFrameworksBuildPhase",
		"Frameworks",
		target.uuid
	);
	for (const file of swiftFiles()) {
		project.addSourceFile(
			path.basename(file),
			{ target: target.uuid },
			group.uuid
		);
	}

	const lists = project.pbxXCConfigurationList();
	const configurations = project.pbxXCBuildConfigurationSection();
	const { buildConfigurations } =
		lists[target.pbxNativeTarget.buildConfigurationList];
	for (const { value } of buildConfigurations) {
		Object.assign(configurations[value].buildSettings, {
			APPLICATION_EXTENSION_API_ONLY: "YES",
			CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
			CODE_SIGN_STYLE: "Automatic",
			GENERATE_INFOPLIST_FILE: "NO",
			INFOPLIST_FILE: `"${TARGET}/Info.plist"`,
			IPHONEOS_DEPLOYMENT_TARGET: DEPLOYMENT_TARGET,
			SWIFT_VERSION: "5.0",
			TARGETED_DEVICE_FAMILY: `"1,2"`,
		});
	}
}

const withTarget = (config, { bundleIdentifier }) =>
	withXcodeProject(config, (mod) => {
		addExtension(mod.modResults, { bundleIdentifier });
		return mod;
	});

/** The app's own half: showing a message as from someone, and Reply. */
const withApp = (config, { groupIdentifier }) =>
	withInfoPlist(
		withEntitlementsPlist(config, (mod) => {
			mod.modResults[COMMUNICATION] = true;
			return mod;
		}),
		(mod) => {
			const activities = mod.modResults.NSUserActivityTypes ?? [];
			mod.modResults.NSUserActivityTypes = [
				...new Set([...activities, MESSAGE_INTENT]),
			];
			mod.modResults.XolaceChatPushGroup = groupIdentifier;
			return mod;
		}
	);

const messaging = "com.google.firebase.MESSAGING_EVENT";

/** Firebase gives every push to one service: this one, since expo-notifications asks to come last. */
const withAndroid = (config) =>
	withAndroidManifest(config, (mod) => {
		const app = AndroidConfig.Manifest.getMainApplicationOrThrow(
			mod.modResults
		);
		const put = (kind, name, more) => {
			const others = (app[kind] ?? []).filter(
				({ $ }) => $["android:name"] !== name
			);
			const own = { "android:exported": "false", "android:name": name };
			app[kind] = [...others, { $: own, ...more }];
		};
		put("service", "expo.modules.chatpush.ChatMessagingService", {
			"intent-filter": [{ action: [{ $: { "android:name": messaging } }] }],
		});
		put("receiver", "expo.modules.chatpush.ReplyReceiver");
		return mod;
	});

/**
 * @param {{ bundleIdentifier: string; groupIdentifier: string; usesLocalServer: boolean }} props
 *   `groupIdentifier`: the App Group that the credential is kept in. `usesLocalServer`: the
 *   extension may reach a backend on this Mac, from the simulator.
 */
module.exports = function withChatNotificationService(config, props) {
	return [withEasExtension, withApp, withFiles, withTarget, withAndroid].reduce(
		(next, plugin) => plugin(next, props),
		config
	);
};
module.exports.addExtension = addExtension;
module.exports.infoPlist = infoPlist;

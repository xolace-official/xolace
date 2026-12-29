/** What the config plugin of Chat v1's notifications puts in each build. */
import { execFile } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const app = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const run = promisify(execFile);

interface Extension {
	bundleIdentifier: string;
	entitlements: Record<string, string[]>;
	targetName: string;
}
interface Component {
	$: Record<string, string>;
	"intent-filter"?: { action: Component[] }[];
}
interface Built {
	/** The app's own part of Android's manifest. */
	android: { receiver?: Component[]; service?: Component[] };
	entitlements: Record<string, unknown>;
	extensions: Extension[];
	infoPlist: Record<string, unknown>;
}

/** The app without the `ios` a native build leaves here: Expo would read that build's answers. */
const clean = mkdtempSync(path.join(tmpdir(), "chat-push-app-"));
for (const name of readdirSync(app)) {
	if (name !== "ios" && name !== "android") {
		symlinkSync(path.join(app, name), path.join(clean, name));
	}
}
afterAll(() => rmSync(clean, { recursive: true }));

/** CI has none of these, and there the config fails without them. */
const SIGN_IN = Object.fromEntries(
	["ANDROID_CLIENT_ID", "IOS_CLIENT_ID", "IOS_URL_SCHEME", "WEB_CLIENT_ID"].map(
		(name) => [`EXPO_PUBLIC_CLERK_GOOGLE_${name}`, "made-up"]
	)
);

/** The app's config as prebuild and EAS read it. */
async function configOf(variant: string, chatV1: string): Promise<Built> {
	const { stdout } = await run(
		path.join(app, "node_modules/.bin/expo"),
		["config", "--type", "introspect", "--json"],
		{
			cwd: clean,
			env: {
				...process.env,
				...SIGN_IN,
				APP_VARIANT: variant,
				EXPO_NO_DOTENV: "1",
				EXPO_PUBLIC_CHAT_V1: chatV1,
			},
			maxBuffer: 10 * 1024 * 1024,
		}
	);
	const { _internal, extra, ios } = JSON.parse(stdout);
	return {
		android: _internal.modResults.android.manifest.manifest.application[0],
		entitlements: ios.entitlements,
		extensions: extra.eas.build.experimental.ios.appExtensions,
		infoPlist: ios.infoPlist,
	};
}

const {
	addExtension,
	infoPlist: writePlist,
} = require("../plugins/with-chat-notification-service.js");
const PLIST_TEXT = /<key>(\w+)<\/key>\s*<string>(.*?)<\/string>/g;
const LAST_FOR_MESSAGES =
	/<intent-filter android:priority="-1">\s*<action android:name="com.google.firebase.MESSAGING_EVENT"/;
const NAME_IN_APP = /const NAME = "(.+)"/;
/** Those of an Android build that show chat messages, and take a reply to one. */
const chatComponents = ({ android }: Built) =>
	[...(android.service ?? []), ...(android.receiver ?? [])].filter(({ $ }) =>
		$["android:name"]?.startsWith("expo.modules.chatpush.")
	);
const TARGET = "XolaceNotificationService";
const COMMUNICATION = "com.apple.developer.usernotifications.communication";
const GROUPS = "com.apple.security.application-groups";

describe("a build with Chat v1", () => {
	it.each([
		["development", "com.xolaceincorg.xolace.dev"],
		["preview", "com.xolaceincorg.xolace.preview"],
		["production", "com.xolaceincorg.xolace"],
	])(
		"has the extension in the app's own App Group: %s",
		{ timeout: 60_000 },
		async (variant, id) => {
			const built = await configOf(variant, "1");
			const { entitlements, extensions, infoPlist } = built;
			expect(extensions.map(({ targetName }) => targetName)).toEqual([
				"ExpoWidgetsTarget",
				TARGET,
			]);
			expect(extensions[1]).toEqual({
				bundleIdentifier: `${id}.NotificationService`,
				entitlements: { [GROUPS]: [`group.${id}`] },
				targetName: TARGET,
			});
			expect(entitlements[GROUPS]).toEqual([`group.${id}`]);
			expect(entitlements[COMMUNICATION]).toBe(true);
			expect(infoPlist.NSUserActivityTypes).toContain("INSendMessageIntent");
			expect(infoPlist.XolaceChatPushGroup).toBe(`group.${id}`);
			// Closed to other apps. Firebase's messages come to the service, and to no other of the app's.
			expect(chatComponents(built).map(({ $, ...more }) => [$, more])).toEqual([
				[
					{
						"android:exported": "false",
						"android:name": "expo.modules.chatpush.ChatMessagingService",
					},
					{
						"intent-filter": [
							{
								action: [
									{
										$: {
											"android:name": "com.google.firebase.MESSAGING_EVENT",
										},
									},
								],
							},
						],
					},
				],
				[
					{
						"android:exported": "false",
						"android:name": "expo.modules.chatpush.ReplyReceiver",
					},
					{},
				],
			]);
		}
	);
});

describe("a build without it, as the store's", () => {
	it("has nothing of it, so nothing new to sign", {
		timeout: 60_000,
	}, async () => {
		const built = await configOf("production", "");
		expect(built.extensions).toHaveLength(1);
		expect(chatComponents(built)).toEqual([]);
		expect(built.entitlements).not.toHaveProperty([COMMUNICATION]);
		expect(built.infoPlist).not.toHaveProperty("XolaceChatPushGroup");
		expect(built.infoPlist.NSUserActivityTypes ?? []).not.toContain(
			"INSendMessageIntent"
		);
	});
});

describe("the Xcode project", () => {
	let folder: string;
	let project: ReturnType<typeof parse>;
	const parse = (file: string) =>
		require("expo/config-plugins").IOSConfig.XcodeUtils.getPbxproj(
			path.dirname(path.dirname(path.dirname(file)))
		);

	beforeAll(async () => {
		folder = mkdtempSync(path.join(tmpdir(), "chat-push-"));
		await run("tar", [
			"-xzf",
			path.join(
				path.dirname(require.resolve("expo/package.json")),
				"template.tgz"
			),
			"-C",
			folder,
		]);
		project = parse(
			path.join(folder, "package/ios/HelloWorld.xcodeproj/project.pbxproj")
		);
		const props = {
			bundleIdentifier: "com.xolace.test.NotificationService",
		};
		addExtension(project, props);
		addExtension(project, props);
	});
	afterAll(() => rmSync(folder, { force: true, recursive: true }));

	const targets = () =>
		Object.values(project.pbxNativeTargetSection()).filter(
			(target): target is Record<string, never> => typeof target === "object"
		);

	it("gets the extension once, inside the app, which waits for it", () => {
		const [main, extension] = targets();
		expect(targets()).toHaveLength(2);
		expect(extension?.productType).toBe(
			'"com.apple.product-type.app-extension"'
		);
		expect(main?.dependencies).toHaveLength(1);
		const embedded = Object.values(
			project.hash.project.objects.PBXCopyFilesBuildPhase
		).flatMap(
			(phase) => (phase as { files?: { comment: string }[] }).files ?? []
		);
		expect(embedded).toEqual([
			expect.objectContaining({
				comment: expect.stringContaining(`${TARGET}.appex`),
			}),
		]);
	});

	it("compiles the shared Swift and the extension's, and none of the app's", () => {
		const { files } = project.pbxSourcesBuildPhaseObj(
			project.findTargetKey(`"${TARGET}"`)
		);
		const names = files.map(
			({ comment }: { comment: string }) => comment.split(" ")[0]
		);
		expect(names).toContain("NotificationService.swift");
		expect(names).toContain("Credential.swift");
		expect(names).not.toContain("ReplyDelegate.swift");
		for (const name of names) {
			expect(
				["Shared", "Extension"].some((part) =>
					existsSync(path.join(app, "modules/chat-push/ios", part, name))
				)
			).toBe(true);
		}
	});

	it("signs it with its own id and entitlements", () => {
		const settings = Object.values(project.pbxXCBuildConfigurationSection())
			.map(
				(one) =>
					(one as { buildSettings?: Record<string, string> }).buildSettings
			)
			.filter((one) => one?.INFOPLIST_FILE === `"${TARGET}/Info.plist"`);
		expect(settings).toHaveLength(2);
		for (const one of settings) {
			expect(one).toMatchObject({
				CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
				PRODUCT_BUNDLE_IDENTIFIER: '"com.xolace.test.NotificationService"',
			});
		}
		// Xcode would put its own build number, or none, over the one EAS writes in the Info.plist.
		for (const one of settings) {
			expect(one).toMatchObject({ GENERATE_INFOPLIST_FILE: "NO" });
		}
	});
});

it("gives the extension's Info.plist all that Xcode and the App Store ask of it", () => {
	const written = writePlist(
		{ ios: { buildNumber: "7" }, version: "1.2.3" },
		{ groupIdentifier: "group.test", usesLocalServer: false }
	);
	expect(
		Object.fromEntries(
			[...written.matchAll(PLIST_TEXT)].map(([, key, value]) => [key, value])
		)
	).toMatchObject({
		CFBundleDisplayName: "Xolace",
		CFBundleExecutable: "$(EXECUTABLE_NAME)",
		CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
		CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
		CFBundleShortVersionString: "1.2.3",
		CFBundleVersion: "7",
	});
});

describe("Android's own names for things", () => {
	const kotlin = (name: string) =>
		readFileSync(
			path.join(
				app,
				"modules/chat-push/android/src/main/java/expo/modules/chatpush",
				name
			),
			"utf8"
		);

	it("are those of the classes in the manifest", () => {
		expect(kotlin("ChatMessagingService.kt")).toContain(
			"class ChatMessagingService : ExpoFirebaseMessagingService()"
		);
		expect(kotlin("ReplyReceiver.kt")).toContain(
			"class ReplyReceiver : BroadcastReceiver()"
		);
	});

	it("leave Firebase's messages to our service: Expo's own asks to come last", () => {
		const manifest = readFileSync(
			path.join(
				path.dirname(require.resolve("expo-notifications/package.json")),
				"android/src/main/AndroidManifest.xml"
			),
			"utf8"
		);
		expect(manifest).toMatch(LAST_FOR_MESSAGES);
	});

	/** As the keychain's below, for `SecureStoreCredential.kt`. */
	it("are where expo-secure-store keeps the credential", () => {
		const folder = path.join(
			path.dirname(require.resolve("expo-secure-store/package.json")),
			"android/src/main/java/expo/modules/securestore"
		);
		const module = readFileSync(
			path.join(folder, "SecureStoreModule.kt"),
			"utf8"
		);
		for (const line of [
			'private const val SHARED_PREFERENCES_NAME = "SecureStore"',
			'const val UNAUTHENTICATED_KEYSTORE_SUFFIX = "keystoreUnauthenticated"',
			'return "$keychainService-$key"',
			"encryptedItem.put(SCHEME_PROPERTY, AESEncryptor.NAME)",
		]) {
			expect(module).toContain(line);
		}
		const encryptor = readFileSync(
			path.join(folder, "encryptors/AESEncryptor.kt"),
			"utf8"
		);
		for (const line of [
			'const val AES_CIPHER = "AES/GCM/NoPadding"',
			'private const val CIPHERTEXT_PROPERTY = "ct"',
			'const val IV_PROPERTY = "iv"',
			'private const val GCM_AUTHENTICATION_TAG_LENGTH_PROPERTY = "tlen"',
			'getKeyStoreAlias(options)}:$suffix"',
			'return "$AES_CIPHER:$baseAlias"',
		]) {
			expect(encryptor).toContain(line);
		}
		const [, name] =
			readFileSync(
				path.join(app, "src/features/chat/push/credential.ts"),
				"utf8"
			).match(NAME_IN_APP) ?? [];
		const ours = kotlin("SecureStoreCredential.kt");
		expect(ours).toContain(`"${name}-${name}"`);
		expect(ours).toContain(
			`"AES/GCM/NoPadding:${name}:keystoreUnauthenticated"`
		);
	});
});

/**
 * The extension reads the credential from where `expo-secure-store` puts it, which is the library's
 * own business: an upgrade could move it, and previews would stop without a word. When this fails,
 * read the library's `query` again, and `Keychain` in modules/chat-push/ios/Shared/Credential.swift.
 * Phones have what the old version wrote.
 */
describe("the credential's place in the keychain", () => {
	const library = readFileSync(
		path.join(
			path.dirname(require.resolve("expo-secure-store/package.json")),
			"ios/SecureStoreModule.swift"
		),
		"utf8"
	);
	const ours = readFileSync(
		path.join(app, "modules/chat-push/ios/Shared/Credential.swift"),
		"utf8"
	);
	const theApps = readFileSync(
		path.join(app, "src/features/chat/push/credential.ts"),
		"utf8"
	);

	it("is made by the library as when this was written", () => {
		for (const line of [
			'var service = keychainService(options.keychainService ?? "app")',
			`service.append(":\\(requireAuthentication ? "auth" : "no-auth")")`,
			"let encodedKey = Data(key.utf8)",
			"kSecClass as String: kSecClassGenericPassword,",
			"kSecAttrService as String: service,",
			"kSecAttrAccount as String: encodedKey",
			"query[kSecAttrAccessGroup as String] = accessGroup",
			"let valueData = value.data(using: .utf8)",
		]) {
			expect(library).toContain(line);
		}
	});

	it("has the app's name for it", () => {
		const [, name] = theApps.match(NAME_IN_APP) ?? [];
		expect(ours).toContain(`Data("${name}".utf8)`);
		expect(ours).toContain(`"${name}:no-auth"`);
	});
});

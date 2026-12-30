/** What Android's push code (`modules/chat-push/android`) takes for granted of others' code. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const app = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const LAST_FOR_MESSAGES =
	/<intent-filter android:priority="-1">\s*<action android:name="com.google.firebase.MESSAGING_EVENT"/;
const NAME_IN_APP = /const NAME = "(.+)"/;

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

	/**
	 * The library's own business: an upgrade could move it, and previews would stop without a word.
	 * When this fails, read the library again, and `SecureStoreCredential.kt`.
	 */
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

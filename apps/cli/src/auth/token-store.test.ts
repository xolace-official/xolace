import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	chmod,
	mkdtemp,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createTokenStore, type Keyring } from "./token-store";

const ACCOUNT = "https://test.clerk.accounts.dev";
const SESSION = { idToken: "id", refreshToken: "rt" };
const OWNER_ONLY = 0o600;
const PERMISSION_BITS = 0o777;
const READ_ONLY_DIR = 0o500;
const OWNER_DIR = 0o700;

const memoryKeyring = () => {
	const state: { value: string | null } = { value: null };
	const keyring: Keyring = {
		delete: () => {
			state.value = null;
		},
		get: () => state.value,
		set: (value) => {
			state.value = value;
		},
	};
	return { keyring, state };
};

// Linux without Secret Service: every call throws.
const missingKeyring: Keyring = {
	delete: () => {
		throw new Error("no keychain");
	},
	get: () => {
		throw new Error("no keychain");
	},
	set: () => {
		throw new Error("no keychain");
	},
};

let dir: string;
let filePath: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "xolace-cli-test-"));
	filePath = join(dir, "xolace", "credentials.json");
});

afterEach(async () => {
	await rm(dir, { force: true, recursive: true });
});

describe("createTokenStore", () => {
	test("round-trips through the keychain and writes no file", async () => {
		const { keyring } = memoryKeyring();
		const store = createTokenStore({ account: ACCOUNT, filePath, keyring });
		await store.save(SESSION);
		expect(await store.load()).toEqual(SESSION);
		await expect(stat(filePath)).rejects.toThrow();
		await store.clear();
		expect(await store.load()).toBeNull();
	});

	test("falls back to an owner-only file without a keychain", async () => {
		const store = createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: missingKeyring,
		});
		await store.save(SESSION);
		expect(await store.load()).toEqual(SESSION);
		expect((await stat(filePath)).mode & PERMISSION_BITS).toBe(OWNER_ONLY);
		await store.clear();
		expect(await store.load()).toBeNull();
	});

	test("keeps other issuers' sessions in the shared file", async () => {
		const devStore = createTokenStore({
			account: "dev",
			filePath,
			keyring: missingKeyring,
		});
		const prodStore = createTokenStore({
			account: "prod",
			filePath,
			keyring: missingKeyring,
		});
		await devStore.save(SESSION);
		await prodStore.save({ refreshToken: "prod-rt" });
		await devStore.clear();
		expect(await prodStore.load()).toEqual({ refreshToken: "prod-rt" });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({
			prod: { refreshToken: "prod-rt", savedAt: expect.any(Number) },
		});
	});

	test("moves a file session into the keychain once one is available", async () => {
		await createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: missingKeyring,
		}).save({ refreshToken: "old" });
		const { keyring, state } = memoryKeyring();
		const store = createTokenStore({ account: ACCOUNT, filePath, keyring });
		expect(await store.load()).toEqual({ refreshToken: "old" });
		await store.save(SESSION);
		expect(state.value).not.toBeNull();
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({});
	});

	test("a refresh saved to the file while the keychain is down wins over the keychain", async () => {
		const { keyring, state } = memoryKeyring();
		const keychain: { down: boolean } = { down: false };
		const flaky: Keyring = {
			...keyring,
			set: (value) => {
				if (keychain.down) {
					throw new Error("keychain locked");
				}
				keyring.set(value);
			},
		};
		const store = createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: flaky,
		});
		await store.save({ refreshToken: "spent" });
		keychain.down = true;
		await store.save({ idToken: "id-2", refreshToken: "fresh" });
		// The keychain still holds the spent token; the file's must win.
		expect(JSON.parse(state.value ?? "{}")).toMatchObject({
			refreshToken: "spent",
		});
		expect(await store.load()).toEqual({
			idToken: "id-2",
			refreshToken: "fresh",
		});
		// Keychain back: the next save moves the session in and empties the file.
		keychain.down = false;
		await store.save({ idToken: "id-3", refreshToken: "fresher" });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({});
		expect(await store.load()).toEqual({
			idToken: "id-3",
			refreshToken: "fresher",
		});
	});

	test("a keychain save whose file cleanup failed still wins", async () => {
		const { keyring } = memoryKeyring();
		const keychain: { down: boolean } = { down: true };
		const flaky: Keyring = {
			...keyring,
			set: (value) => {
				if (keychain.down) {
					throw new Error("keychain locked");
				}
				keyring.set(value);
			},
		};
		const store = createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: flaky,
		});
		await store.save({ refreshToken: "spent" });
		keychain.down = false;
		// The file can't be rewritten (say, a full disk), so the spent entry stays.
		const directory = dirname(filePath);
		await chmod(directory, READ_ONLY_DIR);
		try {
			await expect(store.save({ refreshToken: "fresh" })).rejects.toThrow();
		} finally {
			await chmod(directory, OWNER_DIR);
		}
		expect(JSON.parse(await readFile(filePath, "utf8"))).toMatchObject({
			[ACCOUNT]: { refreshToken: "spent" },
		});
		expect(await store.load()).toEqual({ refreshToken: "fresh" });
	});

	test("treats a corrupt entry as signed out", async () => {
		const { keyring, state } = memoryKeyring();
		state.value = "not json";
		const store = createTokenStore({ account: ACCOUNT, filePath, keyring });
		expect(await store.load()).toBeNull();
	});

	test("clear fails loudly when the keychain entry can't be deleted", async () => {
		const { keyring, state } = memoryKeyring();
		state.value = JSON.stringify(SESSION);
		// A locked keychain: reads work, the delete is refused.
		const stuck: Keyring = {
			...keyring,
			delete: () => {
				throw new Error("keychain locked");
			},
		};
		const store = createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: stuck,
		});
		await expect(store.clear()).rejects.toThrow("Couldn't remove the sign-in");
	});

	test("lock runs one holder at a time, across store instances", async () => {
		const events: string[] = [];
		const hold = (name: string) => async () => {
			events.push(`${name}:start`);
			// Writing a file is what the lock guards, and it yields to the other store.
			await writeFile(`${filePath}.guarded`, name);
			events.push(`${name}:end`);
		};
		// Two stores on one file stand in for two `xolace` processes.
		const first = createTokenStore({
			account: "dev",
			filePath,
			keyring: missingKeyring,
		});
		const second = createTokenStore({
			account: "prod",
			filePath,
			keyring: missingKeyring,
		});
		await Promise.all([first.lock(hold("a")), second.lock(hold("b"))]);
		// Either may win the race; what matters is that they never overlap.
		expect([
			["a:start", "a:end", "b:start", "b:end"],
			["b:start", "b:end", "a:start", "a:end"],
		]).toContainEqual(events);
		await expect(stat(`${filePath}.lock`)).rejects.toThrow();
	});

	test("lock releases when the action throws", async () => {
		const store = createTokenStore({
			account: ACCOUNT,
			filePath,
			keyring: missingKeyring,
		});
		await expect(
			store.lock(() => Promise.reject(new Error("boom")))
		).rejects.toThrow("boom");
		expect(await store.lock(() => Promise.resolve("next"))).toBe("next");
	});
});

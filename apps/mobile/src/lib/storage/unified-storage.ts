import Storage from "expo-sqlite/kv-store";
import { Platform } from "react-native";

const isWeb = typeof window !== "undefined" && Platform.OS === "web";

/** Each name's newest write still on its way to the device; `value: null` removes it. */
const landing = new Map<
	string,
	{ landed: Promise<void>; value: string | null }
>();

/**
 * expo-sqlite runs async writes side by side, so of two quick writes to one name
 * the older could land last and come back at the next launch. Each write waits
 * for the one before it under the same name, whether that landed or failed.
 */
function writeInOrder(name: string, value: string | null): Promise<void> {
	const write = () =>
		value === null ? Storage.removeItem(name) : Storage.setItem(name, value);
	const before = landing.get(name)?.landed;
	const landed = before ? before.then(write, write) : write();
	const newest = { landed, value };
	landing.set(name, newest);
	const settle = () => {
		if (landing.get(name) === newest) {
			landing.delete(name);
		}
	};
	landed.then(settle, settle);
	return landed;
}

export const zustandJSONStorage = {
	getItem: (name: string): string | null => {
		if (isWeb) {
			return window.localStorage.getItem(name);
		}
		// What was last asked for, even while it's still landing.
		const newest = landing.get(name);
		return newest ? newest.value : Storage.getItemSync(name);
	},
	removeItem: async (name: string) => {
		if (isWeb) {
			window.localStorage.removeItem(name);
		} else {
			await writeInOrder(name, null);
		}
	},
	setItem: async (name: string, value: string) => {
		if (isWeb) {
			window.localStorage.setItem(name, value);
		} else {
			await writeInOrder(name, value);
		}
	},
};

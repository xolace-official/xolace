import Storage from "expo-sqlite/kv-store";
import { Platform } from "react-native";

const isWeb = typeof window !== "undefined" && Platform.OS === "web";

export const zustandJSONStorage = {
	getItem: (name: string): string | null => {
		if (isWeb) {
			return window.localStorage.getItem(name);
		}
		return Storage.getItemSync(name);
	},
	removeItem: async (name: string) => {
		if (isWeb) {
			window.localStorage.removeItem(name);
		} else {
			await Storage.removeItem(name);
		}
	},
	setItem: async (name: string, value: string) => {
		if (isWeb) {
			window.localStorage.setItem(name, value);
		} else {
			await Storage.setItem(name, value);
		}
	},
};

/**
 * The same storage, written before `setItem` returns. expo-sqlite runs async
 * writes on a concurrent queue, so of two quick writes the older can land last
 * and come back at the next launch: for a store where that would undo a take.
 */
export const syncJSONStorage = {
	...zustandJSONStorage,
	setItem: (name: string, value: string) => {
		if (isWeb) {
			window.localStorage.setItem(name, value);
		} else {
			Storage.setItemSync(name, value);
		}
	},
};

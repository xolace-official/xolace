import { tokenCache as clerkTokenCache } from "@clerk/expo/token-cache";
import {
	addBreadcrumb,
	captureException,
	captureMessage,
} from "@sentry/react-native";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";

type TokenCache = NonNullable<typeof clerkTokenCache>;

function breadcrumb(message: string, data?: Record<string, unknown>) {
	addBreadcrumb({
		category: "clerk.tokenCache",
		data,
		level: "info",
		message,
	});
}

const SAVED_MARKER_PREFIX = "clerk.tokenCache.saved:";

const markerKey = (key: string) => `${SAVED_MARKER_PREFIX}${key}`;
const wasEverSaved = (key: string) => {
	try {
		return zustandJSONStorage.getItem(markerKey(key)) !== null;
	} catch {
		return false;
	}
};
// Clerk re-saves the client JWT on every FAPI response that carries an
// `authorization` header, so the marker write is throttled to once per process.
const markedThisProcess = new Set<string>();
const markSaved = (key: string) => {
	if (markedThisProcess.has(key)) {
		return;
	}
	markedThisProcess.add(key);
	zustandJSONStorage.setItem(markerKey(key), "1").catch(() => {
		// The marker only sharpens a later MISS report; a lost write loses nothing else.
	});
};
const markCleared = (key: string) => {
	markedThisProcess.delete(key);
	zustandJSONStorage.removeItem(markerKey(key)).catch(() => {
		// As above: diagnostics only.
	});
};

function wrap(cache: TokenCache): TokenCache {
	const { clearToken: clearInner } = cache;
	return {
		async getToken(key: string): Promise<string | null> {
			try {
				const token = await cache.getToken(key);
				breadcrumb("getToken", {
					hit: !!token,
					key,
					length: token?.length ?? 0,
				});
				if (!token && wasEverSaved(key)) {
					captureMessage(
						`Clerk tokenCache MISS for "${key}" (previously saved)`,
						"warning"
					);
				}
				return token ?? null;
			} catch (error) {
				breadcrumb("getToken THREW", { error: stringifyError(error), key });
				captureException(error, {
					tags: { area: "clerk.tokenCache", op: "getToken" },
				});
				throw error;
			}
		},

		async saveToken(key: string, token: string): Promise<void> {
			try {
				await cache.saveToken(key, token);
				markSaved(key);
				// biome-ignore lint/suspicious/noUnnecessaryConditions: Clerk's caller isn't type-checked, and a throw here would fail the save it only reports on.
				breadcrumb("saveToken", { key, length: token?.length ?? 0 });
			} catch (error) {
				breadcrumb("saveToken THREW", { error: stringifyError(error), key });
				captureException(error, {
					tags: { area: "clerk.tokenCache", op: "saveToken" },
				});
				throw error;
			}
		},

		...(clearInner
			? {
					async clearToken(key: string): Promise<void> {
						breadcrumb("clearToken", { key });
						markCleared(key);
						await clearInner.call(cache, key);
					},
				}
			: {}),
	};
}

export const instrumentedTokenCache = clerkTokenCache
	? wrap(clerkTokenCache)
	: clerkTokenCache;

function stringifyError(error: unknown): string {
	return error instanceof Error
		? `${error.name}: ${error.message}`
		: String(error);
}

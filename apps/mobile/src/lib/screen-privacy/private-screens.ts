import {
	type RootScreen,
	type ScreenContext,
	screenOptions,
} from "@/lib/root-screen";

/** The bits of a navigation state this walk reads (expo-router's `NavigationState`). */
interface Route {
	/** Missing only in a partial state, before its navigator has mounted. */
	readonly key?: string;
	readonly name: string;
	readonly state?: Stack;
}
interface Stack {
	readonly index?: number;
	readonly routes: readonly Route[];
}

/** Presentations that leave the screen beneath on show, at an edge or through a gap. */
const SEE_THROUGH = new Set([
	"containedTransparentModal",
	"formSheet",
	"modal",
	"pageSheet",
	"transparentModal",
]);

/** No presentation depends on the context (pinned in `root-screens.test.ts`), so any will do. */
const ANY_CONTEXT: ScreenContext = {
	background: "",
	liquidGlass: false,
	reducedMotion: false,
	surface: "",
};

const seesThrough = (screen: RootScreen) =>
	SEE_THROUGH.has(screenOptions(screen, ANY_CONTEXT)?.presentation ?? "card");

/** The (protected) stack, wherever it sits: expo-router 58 nests the app's root in `__root`. */
function signedInStack(stack: Stack | undefined): Stack | undefined {
	for (const route of stack?.routes ?? []) {
		const found =
			route.name === "(protected)" ? route.state : signedInStack(route.state);
		if (found) {
			return found;
		}
	}
}

/** What the signed-in app has on show, as screen privacy needs it. */
export interface OnShow {
	/** An `allowed` screen is on show: what it opened over lets go at once. */
	readonly allowedOnShow: boolean;
	/** The route keys of the `blocked` screens on show, top first. */
	readonly keys: readonly string[];
}

const NOTHING: OnShow = { allowedOnShow: false, keys: [] };

/**
 * The `blocked` screens on show in the signed-in app, top first: the top screen, then
 * each one beneath a see-through screen (a sheet), down to the first that fills the
 * screen. The top screen counts as see-through too: it may still be sliding in, or held
 * halfway by a back swipe, with the screen beneath it on show. The navigation state moves
 * at the start of a push, not when the screen beneath is gone. A route with no entry (a
 * nested stack such as settings) is a full screen that blocks nothing itself. An `allowed`
 * screen ends the walk, so crisis help or a share screen is never blocked by what it
 * opened over. Each instance has its own key (two chats apart).
 */
export function privateScreensShown(
	root: Stack | undefined,
	registry: readonly RootScreen[]
): OnShow {
	const stack = signedInStack(root);
	if (!stack) {
		return NOTHING;
	}
	const top = stack.index ?? stack.routes.length - 1;
	const keys: string[] = [];
	for (let i = top; i >= 0; i--) {
		const route = stack.routes[i];
		const screen = registry.find((s) => s.name === route?.name);
		if (!route) {
			break;
		}
		if (screen?.capture === "allowed") {
			return { allowedOnShow: true, keys };
		}
		if (screen?.capture === "blocked") {
			keys.push(route.key ?? route.name);
		}
		if (i !== top && !(screen && seesThrough(screen))) {
			break;
		}
	}
	return { allowedOnShow: false, keys };
}

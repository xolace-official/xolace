import {
	type RootScreen,
	type ScreenContext,
	screenOptions,
} from "@/lib/root-screen";

/** The bits of a navigation state this walk reads (expo-router's `NavigationState`). */
type Route = {
	/** Missing only in a partial state, before its navigator has mounted. */
	readonly key?: string;
	readonly name: string;
	readonly state?: Stack;
};
type Stack = { readonly index?: number; readonly routes: readonly Route[] };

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

/**
 * The route keys of the `blocked` screens on show in the signed-in app, top first: the
 * top screen, then each one beneath a see-through screen (a sheet), down to the first that
 * fills the screen. An `allowed` screen ends the walk, so crisis help or a share screen is
 * never blocked by what it opened over. Each instance has its own key (two chats apart).
 */
export function privateScreensShown(
	root: Stack | undefined,
	registry: readonly RootScreen[]
): string[] {
	const stack = signedInStack(root);
	if (!stack) {
		return [];
	}
	const top = stack.index ?? stack.routes.length - 1;
	const keys: string[] = [];
	for (let i = top; i >= 0; i--) {
		const route = stack.routes[i];
		const screen = registry.find((s) => s.name === route?.name);
		if (!(route && screen) || screen.capture === "allowed") {
			break;
		}
		if (screen.capture === "blocked") {
			keys.push(route.key ?? route.name);
		}
		if (!seesThrough(screen)) {
			break;
		}
	}
	return keys;
}

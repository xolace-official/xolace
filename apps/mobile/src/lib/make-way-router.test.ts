/**
 * What a tap does to the open screens, through expo-router's own reducer. An action from the app's container starts
 * from the stack that was in front when the tap landed: once that stack is gone, the next is dropped.
 */
import {
	indexNavigationTree,
	reduceNavigationTree,
	resolveOrigin,
} from "expo-router/build/global-state/reduceNavigationTree.js";
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter.js";
import { afterAll, expect, it, vi } from "vitest";
import { makeWay } from "./make-way";
import { type OpenScreens, sheetsOnTap } from "./sheets-on-tap";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));

const stack = (
	key: string,
	routes: { key?: string; name: string; state?: unknown }[]
) => ({
	index: routes.length - 1,
	key,
	preloadedRoutes: [],
	routeNames: routes.map(({ name }) => name),
	routes: routes.map((route) => ({ key: `${route.name}-1`, ...route })),
	stale: false,
	type: "stack",
});
const options = { routeGetIdList: {}, routeNames: [], routeParamList: {} };

/** The app's container, as `navigationRef` dispatches to it: every action from the same origin. */
function container(start: ReturnType<typeof stack>, front: string) {
	const router = StackRouter({});
	const reduce = (before: never, action: never) =>
		router.getStateForAction(before, action, options as never);
	const registry = new Map([
		["app", { reduce }],
		[front, { reduce }],
	]) as never;
	let state = start as never;
	return {
		dispatch: (action: unknown) => {
			const tree = indexNavigationTree(state);
			const origin = resolveOrigin(tree.rootNode, tree.nodes, registry, front);
			if (origin) {
				const result = reduceNavigationTree(action as never, registry, {
					origin,
					tree,
				});
				state = (result.handled ? result.nextState : state) as never;
			}
		},
		open: () =>
			(state as ReturnType<typeof stack>).routes.map(({ name }) => name),
	};
}

it("closes a sheet with its own stack, and the one under it", () => {
	const start = stack("app", [
		{ name: "today" },
		{ name: "chat/whats-new" },
		{ name: "xolacers", state: stack("roster", [{ name: "index" }]) },
	]);
	const { closes } = sheetsOnTap(start as unknown as OpenScreens);
	expect(closes).toHaveLength(2);
	const app = container(start, "roster");
	makeWay(closes, app.dispatch);
	expect(app.open()).toEqual(["today"]);
});

it("goes down to the nearest tabs and no further, so what is held beneath them stays", () => {
	const beneath = [{ name: "(tabs)" }, { name: "session-end" }];
	const app = container(
		stack("app", [
			...beneath,
			{ key: "tabs-2", name: "(tabs)" },
			{ name: "kindling" },
		]),
		"app"
	);
	app.dispatch({ payload: { name: "(tabs)", params: {} }, type: "POP_TO" });
	expect(app.open()).toEqual(["(tabs)", "session-end", "(tabs)"]);
});

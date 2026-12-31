import { isHeldRoute } from "@/lib/held-routes";
import { canLetGo } from "@/lib/kept-words";

/**
 * What a tapped notification does to each sheet and modal, by its route's name (#1420):
 * - `closes`: it holds nothing they'd miss.
 * - `keeps words`: it closes too, and what they wrote is back when they open it again. It needs
 *   `useWordsBack` and `useKeepsWords`, without which it stays.
 * - `stays`: it runs something, comes only once, or shows crisis help. The new screen opens over it,
 *   and Back returns to it. The chat list has no Back, so a tap that leads there goes nowhere.
 *
 * A test fails for a sheet that isn't here, which stays until it is.
 */
export const SHEETS_ON_TAP: Readonly<
	Record<string, "closes" | "keeps words" | "stays">
> = {
	"age-gate": "stays",
	avatar: "closes",
	"badge-share": "closes",
	"browse-intro": "closes",
	"chat/rate/[conversationId]": "closes",
	"chat/report": "keeps words",
	"chat/request/[requestId]": "closes",
	"chat/waiting/[requestId]": "closes",
	"chat/whats-new": "closes",
	"check-in": "stays",
	"check-in-tool": "closes",
	feedback: "keeps words",
	"gift-code": "keeps words",
	"gift/[code]": "closes",
	"kits/edit-item": "keeps words",
	"kits/link": "stays",
	"kits/make/content": "closes",
	"kits/make/item": "keeps words",
	"kits/reach-out": "closes",
	"kits/report": "closes",
	"kits/share": "stays",
	"kits/timer": "stays",
	"kits/update": "closes",
	"lantern-welcome": "closes",
	"letters/report": "closes",
	"more-talk-time": "stays",
	"pieces/sections": "stays",
	player: "closes",
	"rate/[conversationId]": "closes",
	"ratings/rate": "closes",
	"ratings/tell-us": "keeps words",
	"ratings/whats-new": "closes",
	"reader-appearance": "closes",
	"reader-sources": "closes",
	"reader-transcript": "closes",
	"report-reflection": "closes",
	"session-follow-up": "closes",
	"settings/delete": "stays",
	"settings/reach": "closes",
	"sit-with-this-swap": "closes",
	"steadiness-face-info": "closes",
	"talk-kept": "closes",
	"talk-style": "closes",
	update: "closes",
	upgrade: "stays",
	"welcome-back": "closes",
	"xolacer-edit": "keeps words",
	xolacers: "closes",
};

/** The bits of a navigation state this walk reads (expo-router's `NavigationState`). */
interface Route {
	/** Missing only in a partial state, before its navigator has mounted. */
	readonly key?: string;
	readonly name: string;
	readonly params?: object;
	readonly state?: OpenScreens;
}
export interface OpenScreens {
	readonly index?: number;
	readonly key?: string;
	readonly routes: readonly Route[];
}

/** One sheet to close: its route, and the stack it is in. */
export interface SheetToClose {
	readonly source: string;
	readonly target: string;
}

/** A screen, by the name it has in `SHEETS_ON_TAP`. */
export interface Named {
	readonly name: string;
	readonly params?: object;
}

export interface SheetsOnTap {
	/** The one on top first. */
	readonly closes: readonly SheetToClose[];
	/** What is in front once those are closed. */
	readonly front?: Named;
	/** Something is open that going home would take away. */
	readonly keeps: boolean;
	/** Something is open that they would lose under the chats, which have no way back: all but a chat. */
	readonly stays: boolean;
}

/** Groups, `index` and expo-router's own `__root` are in no path. */
const UNNAMED = /^(\(.+\)|index|__root)$/;
const nameIn = (parent: string, { name }: Route) =>
	[parent, ...name.split("/")]
		.filter((part) => part && !UNNAMED.test(part))
		.join("/");

/**
 * From the nearest tabs up to the one on top. Some screens open the tabs again over them (Session
 * end's "you/steadiness"), and a tap goes no further down than those, so it takes nothing beneath.
 */
const opened = ({ index, routes }: OpenScreens) => {
	const open = index === undefined ? routes : routes.slice(0, index + 1);
	return open.slice(
		Math.max(
			0,
			open.findLastIndex(({ name }) => name === "(tabs)")
		)
	);
};

/** A chat keeps its words and its place in the list, so leaving one loses nothing. */
const CHATS: ReadonlySet<string> = new Set([
	"chat/[conversationId]",
	"xolace-channel",
]);
/** Not a sheet, but the kit they are making is saved nowhere until it is done. */
const UNSAVED = "kits/make";
const isKept = (name: string) => {
	const onTap = SHEETS_ON_TAP[name];
	return onTap === undefined
		? name === UNSAVED || (isHeldRoute(`/${name}`) && !CHATS.has(name))
		: onTap !== "closes";
};
const canClose = (name: string, key: string | undefined) =>
	SHEETS_ON_TAP[name] === "closes" ||
	(SHEETS_ON_TAP[name] === "keeps words" && canLetGo(key));

const holds = (route: Route, name: string): boolean =>
	isKept(name) ||
	(route.state
		? opened(route.state).some((inside) => holds(inside, nameIn(name, inside)))
		: false);

/** Whether a screen is open, in front or beneath others. */
export const isOpen = (
	root: OpenScreens | undefined,
	name: string,
	parent = ""
): boolean =>
	root !== undefined &&
	opened(root).some((route) => {
		const here = nameIn(parent, route);
		return here === name || isOpen(route.state, name, here);
	});

const PARAM = /\[(\w+)\]/g;

/** The same screen about the same thing: going there again leaves it as it is. */
export const isSame = (one: Named | undefined, other: Named | undefined) =>
	one !== undefined &&
	one.name === other?.name &&
	[...one.name.matchAll(PARAM)].every(([, param = ""]) => {
		const [here, there] = [one, other].map(
			({ params }) => (params as Record<string, unknown> | undefined)?.[param]
		);
		return here === there;
	});

/**
 * From the top down: every sheet that closes, as far as the first screen that isn't one or is
 * where the notification leads (`to`).
 */
export function sheetsOnTap(
	root: OpenScreens | undefined,
	to?: Named
): SheetsOnTap {
	const closes: SheetToClose[] = [];
	const walk = (
		stack: OpenScreens,
		parent: string
	): Omit<SheetsOnTap, "closes" | "keeps"> => {
		const routes = [...opened(stack)];
		let route = routes.pop();
		while (route) {
			const name = nameIn(parent, route);
			const sheet =
				canClose(name, route.key) &&
				!isSame({ name, params: route.params }, to);
			if (!(sheet && route.key && stack.key)) {
				break;
			}
			closes.push({ source: route.key, target: stack.key });
			route = routes.pop();
		}
		if (!route) {
			return { stays: false };
		}
		const name = nameIn(parent, route);
		const beneath = routes.some((under) => holds(under, nameIn(parent, under)));
		const inside = route.state && walk(route.state, name);
		const front = inside ? inside.front : { name, params: route.params };
		return {
			front,
			stays:
				beneath ||
				isKept(name) ||
				(inside ? inside.stays : isHeldRoute(`/${name}`) && !CHATS.has(name)),
		};
	};
	if (!root) {
		return { closes, keeps: false, stays: false };
	}
	const { front, stays } = walk(root, "");
	const keeps = stays || (front !== undefined && CHATS.has(front.name));
	return { closes, front, keeps, stays };
}

import { isHeldRoute } from "@/lib/held-routes";

/**
 * What a tapped notification does to each sheet and modal, by its route's name (#1420). `closes`
 * is for one that holds nothing they'd miss. One that `stays` is beneath what the notification
 * opens, and Back returns to it: it has words in it, runs something, comes only once, or shows
 * crisis help. A test fails for a sheet that isn't here, which stays until it is.
 *
 * A step inside a sheet with a stack of its own can be here too, and keeps all of that sheet.
 */
export const SHEETS_ON_TAP: Readonly<Record<string, "closes" | "stays">> = {
	"age-gate": "stays",
	avatar: "closes",
	"badge-share": "closes",
	"browse-intro": "closes",
	"chat/rate/[conversationId]": "stays",
	"chat/report": "stays",
	"chat/request/[requestId]": "closes",
	"chat/waiting/[requestId]": "closes",
	"chat/whats-new": "closes",
	"check-in": "stays",
	"check-in-tool": "closes",
	feedback: "stays",
	"gift-code": "stays",
	"gift/[code]": "closes",
	"kits/edit-item": "stays",
	"kits/link": "stays",
	"kits/make/content": "closes",
	"kits/make/item": "stays",
	"kits/reach-out": "closes",
	"kits/report": "closes",
	"kits/share": "stays",
	"kits/timer": "stays",
	"kits/update": "closes",
	"lantern-welcome": "closes",
	"letters/report": "closes",
	"more-talk-time": "stays",
	"pieces/sections": "stays",
	player: "stays",
	"rate/[conversationId]": "stays",
	"ratings/rate": "closes",
	"ratings/tell-us": "stays",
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
	"xolacer-edit": "stays",
	xolacers: "closes",
	"xolacers/primer": "stays",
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
	/** Something is open that going back down the stack would take away. */
	readonly keeps: boolean;
}

/** Groups, `index` and expo-router's own `__root` are in no path. */
const UNNAMED = /^(\(.+\)|index|__root)$/;
const nameIn = (parent: string, { name }: Route) =>
	[parent, ...name.split("/")]
		.filter((part) => part && !UNNAMED.test(part))
		.join("/");

/** Up to the one on top. */
const opened = ({ index, routes }: OpenScreens) =>
	index === undefined ? routes : routes.slice(0, index + 1);

/** A chat keeps its words and its place in the list, so leaving one loses nothing. */
const CHATS: ReadonlySet<string> = new Set([
	"chat/[conversationId]",
	"xolace-channel",
]);
const isKept = (name: string) =>
	SHEETS_ON_TAP[name] === "stays" ||
	(SHEETS_ON_TAP[name] === undefined &&
		isHeldRoute(`/${name}`) &&
		!CHATS.has(name));

const holds = (route: Route, name: string): boolean =>
	isKept(name) ||
	(route.state
		? opened(route.state).some((inside) => holds(inside, nameIn(name, inside)))
		: false);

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
	): Omit<SheetsOnTap, "closes"> => {
		const routes = [...opened(stack)];
		let route = routes.pop();
		while (route) {
			const name = nameIn(parent, route);
			const sheet =
				SHEETS_ON_TAP[name] === "closes" &&
				!holds(route, name) &&
				!isSame({ name, params: route.params }, to);
			if (!(sheet && route.key && stack.key)) {
				break;
			}
			closes.push({ source: route.key, target: stack.key });
			route = routes.pop();
		}
		if (!route) {
			return { keeps: false };
		}
		const name = nameIn(parent, route);
		const beneath = routes.some((under) => holds(under, nameIn(parent, under)));
		const inside = route.state && walk(route.state, name);
		const front = inside ? inside.front : { name, params: route.params };
		return {
			front,
			keeps:
				beneath ||
				isKept(name) ||
				(inside ? inside.keeps : isHeldRoute(`/${name}`)),
		};
	};
	return root ? { closes, ...walk(root, "") } : { closes, keeps: false };
}

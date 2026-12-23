import { fitSheet, type RootScreen } from "@/lib/root-screen";
import { APPEAL } from "./appeal/copy";
import { KIT_SHELF } from "./shelf/copy";
import { KIT_SUBMIT } from "./submit/copy";

export const kitsScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "kits/index",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: "Your kits",
		},
	},
	// Explore's "See all" and "Find a kit" (#1237).
	{
		capture: "follows",
		name: "kits/shelf",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: KIT_SHELF.title,
		},
	},
	{
		capture: "follows",
		name: "kits/[kitId]",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: "",
		},
	},
	// A share link's kit (#1240): the same page, by the link's id.
	{
		capture: "follows",
		name: "kit/[shareId]",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: "",
		},
	},
	// Their own tools' words fill it, and it nests its own stack.
	{ capture: "blocked", name: "kits/make" },
	{
		capture: "follows",
		name: "kits/timer",
		options: ({ background }) => ({
			contentStyle: { backgroundColor: background },
			gestureEnabled: false,
			headerShown: false,
			presentation: "fullScreenModal",
		}),
	},
	{ capture: "follows", name: "kits/reach-out", options: fitSheet },
	{ capture: "follows", name: "kits/report", options: fitSheet },
	{ capture: "follows", name: "kits/share", options: fitSheet },
	{ capture: "follows", name: "kits/update", options: fitSheet },
	// Shelf consent (#1244): a name, a campus and the words they're changing.
	{
		capture: "blocked",
		name: "kits/submit",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: KIT_SUBMIT.put,
		},
	},
	// Their note to the team about a rejection (#1245).
	{
		capture: "blocked",
		name: "kits/appeal",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: APPEAL.title,
		},
	},
	// A kit's item in their own words (#1243).
	{
		capture: "blocked",
		name: "kits/edit-item",
		options: { headerShown: true, presentation: "pageSheet", title: "" },
	},
	{ capture: "follows", name: "kits/link", options: fitSheet },
];

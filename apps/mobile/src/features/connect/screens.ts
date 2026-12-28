import type { NativeStackNavigationOptions } from "expo-router";
import {
	fitSheet,
	PLAYER_OPTIONS,
	type RootScreen,
	type ScreenContext,
} from "@/lib/root-screen";

const THREAD_OPTIONS = {
	headerBackButtonDisplayMode: "minimal",
	headerShadowVisible: false,
	headerShown: true,
	title: "",
} as const;

const editOptions = (context: ScreenContext): NativeStackNavigationOptions => ({
	...fitSheet(context),
	headerShown: true,
	sheetAllowedDetents: [1],
});

export const connectScreens: readonly RootScreen[] = [
	{
		capture: "blocked",
		name: "chat/[conversationId]",
		options: THREAD_OPTIONS,
	},
	{
		capture: "follows",
		name: "chat/request/[requestId]",
		options: { headerShown: true, presentation: "pageSheet", title: "" },
	},
	{
		capture: "follows",
		name: "chat/rate/[conversationId]",
		options: fitSheet,
	},
	{
		// What they write in it is about someone, in their own words.
		capture: "blocked",
		name: "chat/report",
		options: { headerShown: true, presentation: "pageSheet", title: "" },
	},
	{
		capture: "follows",
		name: "chat/waiting/[requestId]",
		options: fitSheet,
	},
	{ capture: "follows", name: "chat/whats-new", options: PLAYER_OPTIONS },
	{ capture: "follows", name: "xolace-channel", options: THREAD_OPTIONS },
	{ capture: "follows", name: "xolacer/[profileId]" },
	{
		capture: "follows",
		name: "xolacers",
		options: { headerShown: false, presentation: "pageSheet" },
	},
	{ capture: "follows", name: "xolacer-setup" },
	{ capture: "follows", name: "xolacer-edit", options: editOptions },
	{ capture: "follows", name: "age-gate", options: fitSheet },
	{ capture: "follows", name: "rate/[conversationId]", options: fitSheet },
];

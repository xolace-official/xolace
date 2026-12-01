import { plusCard } from "@/features/settings/home/home-model";
import type { SettingsHome } from "@/features/settings/home/settings-home-data";

const ignore = () => undefined;

export const HOME_ACTIONS: SettingsHome["actions"] = {
	checkForUpdates: ignore,
	open: ignore,
	openPlus: ignore,
	openWhatsNew: ignore,
};

const REFILLS_ON = "2026-12-01";

export const HOME_PLUS: SettingsHome["state"] = {
	mode: "System",
	notifications: "On",
	plus: plusCard("plus", { refillsOn: REFILLS_ON, talkMinutes: 32 }),
	signIn: "Apple",
	tone: "Gentle",
	update: { label: "Check for updates", value: "" },
	version: "Version 1.18.0 · Update Nov 30, 2026",
	widget: "On your screen",
};

export const HOME_FREE: SettingsHome["state"] = {
	...HOME_PLUS,
	plus: plusCard("free", { refillsOn: REFILLS_ON, talkMinutes: 5 }),
};

export const HOME_UPDATED: SettingsHome["state"] = {
	...HOME_PLUS,
	update: { label: "Check for updates", value: "Up to date" },
};

export const HOME_LOADING: SettingsHome["state"] = {
	...HOME_PLUS,
	notifications: undefined,
	plus: plusCard("plus", undefined),
	signIn: undefined,
	tone: undefined,
	widget: undefined,
};

export const HOME_PLUS_LOADING: SettingsHome["state"] = {
	...HOME_PLUS,
	plus: plusCard("loading", undefined),
};

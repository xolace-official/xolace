import { router } from "expo-router";
import type { Today } from "../today-data";

const DOOR_HREF = {
	sit: "/dev/sit-with-this/today",
	talk: "/talk",
	vent: "/voice-vent",
} as const;

export const FIXTURE_ACTIONS: Today["actions"] = {
	answerFinding: () => undefined,
	answerKept: () => router.push("/dev/reflect/first-open"),
	dismissFinding: () => undefined,
	letGoKept: () => undefined,
	markPlusLineSeen: () => undefined,
	openDoor: (door) => router.push(DOOR_HREF[door]),
	openExplore: () => undefined,
	openHelp: () => router.push("/crisis-resources"),
	openKindling: () => router.push("/kindling"),
	openMoment: () => undefined,
	openMoments: () => undefined,
	openPlusLine: () => undefined,
	openQuotes: () => undefined,
	openStreak: () => router.navigate("/you"),
	openTrack: () => undefined,
	openXolacers: () => router.push("/dev/chat/roster"),
	pressReflect: () => undefined,
	rekindle: () => undefined,
	seeKindlingPlus: () => undefined,
	talkForKindling: () => router.push(DOOR_HREF.talk),
	turnOffReminder: () => undefined,
};

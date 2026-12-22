import { streakMilestoneCopy } from "../streaks/milestones";

export type AchievementCategory =
	| "getting_started"
	| "streak"
	| "showing_up"
	| "exploring"
	| "understanding";

export const ACHIEVEMENT_CATEGORIES: readonly {
	category: AchievementCategory;
	title: string;
}[] = [
	{ category: "getting_started", title: "Getting started" },
	{ category: "streak", title: "Streak" },
	{ category: "showing_up", title: "Showing up" },
	{ category: "exploring", title: "Exploring" },
	{ category: "understanding", title: "Understanding" },
];

type Sparks = 10 | 25 | 50 | 100;

export type GoalCounter =
	| "sessions"
	| "streak"
	| "days_showed_up"
	| "pieces_read"
	| "areas_unlocked";

export interface Achievement {
	achievementId: string;
	artKey: string;
	category: AchievementCategory;
	copy: string;
	goal?: { counter: GoalCounter; target: number };
	sparks: Sparks;
	title: string;
}

const showingUp = (days: number, sparks: Sparks) =>
	({
		achievementId: `showing-up-${days}`,
		artKey: `showing-up-${days}`,
		category: "showing_up",
		copy: `You've come back ${days} different days.`,
		goal: { counter: "days_showed_up", target: days },
		sparks,
		title: `${days} days showing up`,
	}) as const;

const read = (pieces: number, sparks: Sparks) =>
	({
		achievementId: `read-${pieces}`,
		artKey: `read-${pieces}`,
		category: "exploring",
		copy: `${pieces} different pieces read.`,
		goal: { counter: "pieces_read", target: pieces },
		sparks,
		title: `Read ${pieces}`,
	}) as const;

const exploring = (achievementId: string, title: string, copy: string) => ({
	achievementId,
	artKey: achievementId,
	category: "exploring" as const,
	copy,
	sparks: 10 as const,
	title,
});

const understanding = (areas: number, title: string, copy: string) =>
	({
		achievementId: `understanding-${areas}`,
		artKey: `understanding-${areas}`,
		category: "understanding",
		copy,
		goal: { counter: "areas_unlocked", target: areas },
		sparks: 50,
		title,
	}) as const;

export const FIXED_ACHIEVEMENTS = [
	{
		achievementId: "joined",
		artKey: "joined",
		category: "getting_started",
		copy: "You found your way to the fire.",
		sparks: 10,
		title: "Joined Xolace",
	},
	{
		achievementId: "first-session",
		artKey: "first-session",
		category: "getting_started",
		copy: "You said what was there. That's the hardest part.",
		goal: { counter: "sessions", target: 1 },
		sparks: 10,
		title: "First session",
	},
	showingUp(5, 25),
	showingUp(10, 25),
	showingUp(25, 25),
	showingUp(50, 50),
	showingUp(100, 50),
	showingUp(250, 100),
	showingUp(500, 100),
	showingUp(1000, 100),
	exploring("first-talk", "First talk", "You talked it through out loud."),
	{
		...exploring(
			"first-read",
			"First read",
			"You finished something from the library."
		),
		goal: { counter: "pieces_read", target: 1 },
	},
	read(5, 25),
	read(10, 25),
	read(25, 50),
	read(50, 50),
	exploring(
		"first-quote",
		"First quote saved",
		"You saved words that spoke to you."
	),
	exploring("sat-with-it", "Sat with it", "You stayed with what came up."),
	exploring("first-exercise", "First exercise", "You tried something new."),
	exploring(
		"first-kindling",
		"First kindling finished",
		"You followed it through."
	),
	exploring(
		"asked-for-chat",
		"Asked for a chat",
		"You reached out. That takes courage."
	),
	exploring(
		"first-xolacer-chat",
		"First Xolacer chat",
		"You had your first conversation with a Xolacer."
	),
	exploring(
		"shared-reflection",
		"Shared a reflection",
		"Your words might help someone feel less alone."
	),
	exploring(
		"first-listen",
		"First listen",
		"You let something carry you for a while."
	),
	exploring(
		"first-letter",
		"First letter",
		"You wrote something kind for a stranger."
	),
	// Names no need: a badge is seen by the person alone, but stays neutral (#1189).
	exploring(
		"first-kit",
		"Borrowed a kit",
		"You took on what helped someone else."
	),
	exploring(
		"first-kit-made",
		"Made a kit",
		"You put what helps you all in one place."
	),
	exploring("widget-opened", "One tap in", "You found a quicker way in."),
	exploring(
		"widget-placed",
		"Within reach",
		"You gave Xolace a place on your screen."
	),
	understanding(
		1,
		"First area unlocked",
		"Xolace is starting to understand you."
	),
	understanding(3, "Three areas unlocked", "The picture is filling in."),
	understanding(8, "Every area unlocked", "Xolace sees the whole of you."),
] as const satisfies readonly Achievement[];

export type FixedAchievementId =
	(typeof FIXED_ACHIEVEMENTS)[number]["achievementId"];
export type AchievementId = FixedAchievementId | `streak-${number}`;

export function rungsCounting(counter: GoalCounter) {
	return FIXED_ACHIEVEMENTS.flatMap((a) =>
		"goal" in a && a.goal.counter === counter
			? [{ achievementId: a.achievementId, target: a.goal.target }]
			: []
	);
}

export function showingUpRungAt(days: number): FixedAchievementId | undefined {
	return rungsCounting("days_showed_up").find((r) => r.target === days)
		?.achievementId;
}

export function ladderRungsThrough(
	counter: GoalCounter,
	count: number
): FixedAchievementId[] {
	return rungsCounting(counter)
		.filter((r) => r.target <= count)
		.map((r) => r.achievementId);
}

export function ladderTop(counter: GoalCounter): number {
	return Math.max(0, ...rungsCounting(counter).map((r) => r.target));
}

const STREAK_STAGES: readonly { stage: string; rungs: readonly number[] }[] = [
	{ rungs: [3, 5, 7], stage: "spark" },
	{ rungs: [10, 14, 21], stage: "kindling" },
	{ rungs: [30, 40, 50, 60], stage: "campfire" },
	{ rungs: [70, 80, 90], stage: "moon" },
	{ rungs: [100, 120, 140, 160, 180], stage: "hearth" },
];
const STREAK_BONFIRE_FROM = 200;
const STREAK_EVERY_AFTER_BONFIRE = 30;
const DAYS_PER_YEAR = 365;
const STREAK_YEAR_ART_CAP = 5;

const EARLY_STREAK_COPY: Readonly<Record<number, string>> = {
	3: "Three days in. The spark is catching.",
	5: "Five days. It's starting to glow.",
	10: "Ten days. You keep coming back.",
	14: "Two weeks by the fire.",
	21: "Three weeks. This is becoming yours.",
};

const STREAK_SPARK_TIERS: readonly { upTo: number; sparks: Sparks }[] = [
	{ sparks: 10, upTo: 7 },
	{ sparks: 25, upTo: 30 },
	{ sparks: 50, upTo: 100 },
	{ sparks: 100, upTo: Number.POSITIVE_INFINITY },
];

const isYearRung = (days: number) => days % DAYS_PER_YEAR === 0;

export function isStreakRung(days: number): boolean {
	if (!Number.isInteger(days) || days <= 0) {
		return false;
	}
	if (isYearRung(days)) {
		return true;
	}
	if (days >= STREAK_BONFIRE_FROM) {
		return (days - STREAK_BONFIRE_FROM) % STREAK_EVERY_AFTER_BONFIRE === 0;
	}
	return STREAK_STAGES.some(({ rungs }) => rungs.includes(days));
}

function streakArtKey(days: number): string {
	if (isYearRung(days)) {
		return `streak-year-${Math.min(days / DAYS_PER_YEAR, STREAK_YEAR_ART_CAP)}`;
	}
	for (const { stage, rungs } of STREAK_STAGES) {
		const pip = rungs.indexOf(days);
		if (pip !== -1) {
			return `streak-${stage}-${pip + 1}`;
		}
	}
	return "streak-bonfire";
}

function streakSparks(days: number): Sparks {
	const tier = STREAK_SPARK_TIERS.find(({ upTo }) => days <= upTo);
	return tier?.sparks ?? 100;
}

function streakTitle(days: number): string {
	if (!isYearRung(days)) {
		return `${days} days by the fire`;
	}
	const years = days / DAYS_PER_YEAR;
	return years === 1 ? "A year by the fire" : `${years} years by the fire`;
}

function streakAchievement(days: number): Achievement | undefined {
	if (!isStreakRung(days)) {
		return;
	}
	return {
		achievementId: `streak-${days}`,
		artKey: streakArtKey(days),
		category: "streak",
		copy: EARLY_STREAK_COPY[days] ?? streakMilestoneCopy(days),
		goal: { counter: "streak", target: days },
		sparks: streakSparks(days),
		title: streakTitle(days),
	};
}

export function nextStreakRungAfter(days: number): number {
	let next = Math.max(Math.floor(days), 0) + 1;
	while (!isStreakRung(next)) {
		next += 1;
	}
	return next;
}

export function streakAchievementsThrough(days: number): Achievement[] {
	const rungs: Achievement[] = [];
	for (let n = 1; n <= days; n++) {
		const rung = streakAchievement(n);
		if (rung) {
			rungs.push(rung);
		}
	}
	return rungs;
}

const STREAK_ID = /^streak-([1-9]\d*)$/;

export function findAchievement(
	achievementId: string
): Achievement | undefined {
	const streak = STREAK_ID.exec(achievementId);
	if (streak?.[1]) {
		return streakAchievement(Number(streak[1]));
	}
	return FIXED_ACHIEVEMENTS.find((a) => a.achievementId === achievementId);
}

export const BADGE_ART_FALLBACK = "fallback";

export const BADGE_ART_KEYS: readonly string[] = [
	...FIXED_ACHIEVEMENTS.map((a) => a.artKey),
	...STREAK_STAGES.flatMap(({ stage, rungs }) =>
		rungs.map((_, pip) => `streak-${stage}-${pip + 1}`)
	),
	"streak-bonfire",
	...Array.from(
		{ length: STREAK_YEAR_ART_CAP },
		(_, year) => `streak-year-${year + 1}`
	),
];

export const UPLOADABLE_ART_KEYS: ReadonlySet<string> = new Set([
	...BADGE_ART_KEYS,
	BADGE_ART_FALLBACK,
]);

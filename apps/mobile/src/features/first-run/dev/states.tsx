import type { ComponentProps } from "react";
import type { DevState } from "@/dev/dev-state";
import { FixtureFirstRun } from "@/features/first-run/dev/fixture-first-run";
import type { StoryScene } from "../story/use-story-scene";

const OPTIONS = { headerShown: false };
const show =
	(props: ComponentProps<typeof FixtureFirstRun>) =>
	({ revealed }: { revealed: boolean }) => (
		<FixtureFirstRun {...props} revealed={revealed} />
	);
const still = (scene: StoryScene, start: "landing" | "seat" = "landing") =>
	show({ scene, start });
const signing = (auth: "apple" | "google", aa: number) =>
	still({ aa, at: 1500, auth }, "seat");

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "landing",
		options: OPTIONS,
		Screen: show({ outcome: "signed-in" }),
		title: "Landing, live through to seated",
	},
	{
		id: "landing-wordmark",
		options: OPTIONS,
		Screen: still({ at: 1300 }),
		title: "Landing, the dots spelling Xolace (1.3 s)",
	},
	{
		id: "landing-settled",
		options: OPTIONS,
		Screen: still({ at: 5000 }),
		title: "Landing, settled",
	},
	{
		id: "landing-reduced",
		options: OPTIONS,
		Screen: show({ reduced: true }),
		title: "Landing, Reduce Motion",
	},
	{
		id: "story",
		options: OPTIONS,
		Screen: show({ outcome: "signed-in", start: "story" }),
		title: "Story, live from the first card",
	},
	{
		id: "card-mirror-tangle",
		options: OPTIONS,
		Screen: still({ at: 1800, beat: 0 }),
		title: "Card 1: the Mirror, before the word",
	},
	{
		id: "card-mirror",
		options: OPTIONS,
		Screen: still({ at: 4500, beat: 0 }),
		title: "Card 1: the Mirror, the word found",
	},
	{
		id: "card-vent",
		options: OPTIONS,
		Screen: still({ at: 2000, beat: 1 }),
		title: "Card 2: Vent",
	},
	{
		id: "card-vent-letting-go",
		options: OPTIONS,
		Screen: still({ at: 3500, beat: 1 }),
		title: "Card 2: Vent, letting go",
	},
	{
		id: "card-around-you",
		options: OPTIONS,
		Screen: still({ at: 4500, beat: 2 }),
		title: "Card 3: Around you",
	},
	{
		id: "card-xolacers",
		options: OPTIONS,
		Screen: still({ at: 3000, beat: 3 }),
		title: "Card 4: Xolacers",
	},
	{
		id: "story-reduced",
		options: OPTIONS,
		Screen: show({ reduced: true, start: "story" }),
		title: "Story, Reduce Motion",
	},
	{
		id: "seat",
		options: OPTIONS,
		Screen: show({ outcome: "signed-in", start: "seat" }),
		title: "Seat, live: a tap signs in after 1.2 s",
	},
	{
		id: "seat-held",
		options: OPTIONS,
		Screen: still({ at: 1500 }, "seat"),
		title: "Seat, settled",
	},
	{
		id: "signing-in-apple",
		options: OPTIONS,
		Screen: signing("apple", 600),
		title: "Seat, signing in with Apple (spinner)",
	},
	{
		id: "signing-in-google",
		options: OPTIONS,
		Screen: signing("google", 600),
		title: "Seat, signing in with Google (spinner)",
	},
	{
		id: "signed-in-coal",
		options: OPTIONS,
		Screen: signing("apple", 1450),
		title: "Seat, signed in: the coal on its way",
	},
	{
		id: "seat-catching",
		options: OPTIONS,
		Screen: signing("apple", 2100),
		title: "Seat, the light spreading from the coal",
	},
	{
		id: "seated",
		options: OPTIONS,
		Screen: signing("apple", 2900),
		title: "Seat, seated",
	},
	{
		id: "sign-in-cancelled",
		options: OPTIONS,
		Screen: show({ outcome: "cancelled", start: "seat" }),
		title: "Seat: a tap backs out of the sheet",
	},
	{
		id: "sign-in-failed",
		options: OPTIONS,
		Screen: show({ outcome: "failed", start: "seat" }),
		title: "Seat: a tap fails (the app also toasts)",
	},
	{
		id: "seat-waiting",
		options: OPTIONS,
		Screen: show({ start: "seat" }),
		title: "Seat: a sheet that never comes back",
	},
	{
		id: "seat-reduced",
		options: OPTIONS,
		Screen: show({ outcome: "signed-in", reduced: true, start: "seat" }),
		title: "Seat, Reduce Motion",
	},
];

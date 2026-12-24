import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { EXERCISES } from "../seed";
import { curatedNeeds, shelfConfig } from "./curation";
import { SEEDED_BY, type SeedKit, shelveKit } from "./seed";

/**
 * Example partner kits for the shelf, run by hand from the Convex dashboard of
 * staging or a dev deployment: `kits/seedPartnerKits:run`, with no arguments.
 * The partners are made up, and no kit has a maker's profile, as with any
 * partner kit. Running it again adds only what isn't on the shelf. It skips
 * review, so it refuses to run in production. Take one off in admin.
 *
 * It brings all it needs: the needs, the exercises and the shelf's title are
 * added when missing, and left alone when there. Exercises are the only content
 * its items open, since tracks and reads are uploaded by hand.
 */

const EXAMS = { label: "Exams", slug: "exams" };
const CANT_SLEEP = { label: "Can't sleep", slug: "cant-sleep" };
const SUNDAY_DREAD = { label: "Sunday dread", slug: "sunday-dread" };
const BREAKUP = { label: "A breakup", slug: "breakup" };
const LONELINESS = { label: "Loneliness", slug: "loneliness" };
const NEW_PLACE = { label: "New place", slug: "new-place" };

const PARTNER_KITS: (SeedKit & { partner: string })[] = [
	{
		coverKey: "dawn",
		forWhen: "The night before an exam, when your head won't stop",
		items: [
			{
				contentKey: "reset",
				howToTell: "Your shoulders drop a little",
				kind: "exercise",
				name: "Three breaths",
				steps: [],
				whenToUse: "When you notice you've read the same line four times",
			},
			{
				action: { kind: "timer", minutes: 10 },
				howToTell: "You can start the next page",
				kind: "plain",
				name: "Ten minutes away from the desk",
				steps: ["Leave your phone behind", "Walk somewhere with a window"],
				whenToUse: "When revision stops going in",
			},
			{
				howToTell: "Tomorrow feels like fewer decisions",
				kind: "plain",
				name: "Pack your bag tonight",
				note: "One less thing for the morning.",
				steps: [
					"Put in your ID, pens and water",
					"Check the room and the time",
					"Leave the bag by the door",
				],
				whenToUse: "Once you've decided to stop for the night",
			},
			{
				contentKey: "studies",
				howToTell: "You feel less alone with it",
				kind: "xolacer",
				name: "Talk it through with a Xolacer",
				steps: [],
				whenToUse: "When the worry is bigger than the exam",
			},
		],
		name: "The night before",
		needs: [EXAMS, CANT_SLEEP],
		partner: "Campus Care",
	},
	{
		coverKey: "dusk",
		forWhen: "When it's late and you're still awake",
		items: [
			{
				contentKey: "slow_it_down",
				howToTell: "Your breathing finds its own pace",
				kind: "exercise",
				name: "Breathe a little slower",
				steps: [],
				whenToUse: "When you're in bed and your body is still rushing",
			},
			{
				howToTell: "The list stops going round",
				kind: "plain",
				name: "Write tomorrow down",
				steps: [
					"Take paper, not your phone",
					"List what's on your mind",
					"Put it in another room",
				],
				whenToUse: "When you keep going over what you have to do",
			},
			{
				action: { kind: "timer", minutes: 20 },
				howToTell: "Your eyes start to feel heavy",
				kind: "plain",
				name: "Get up for a bit",
				steps: ["Keep the lights low", "Sit somewhere that isn't your bed"],
				whenToUse: "When you've been lying there for a while",
			},
		],
		name: "Still awake",
		needs: [CANT_SLEEP],
		partner: "Night Desk",
	},
	{
		coverKey: "ember",
		forWhen: "Sunday evening, when Monday already feels heavy",
		items: [
			{
				contentKey: "name_the_room",
				howToTell: "You're back in this evening, not tomorrow",
				kind: "exercise",
				name: "Come back to the room",
				steps: [],
				whenToUse: "When you're already living Monday in your head",
			},
			{
				howToTell: "Monday has one clear place to start",
				kind: "plain",
				name: "Pick one first thing",
				steps: ["Choose one small task", "Write it where you'll see it"],
				whenToUse: "When the whole week shows up at once",
			},
			{
				howToTell: "There's something in the week that's yours",
				kind: "plain",
				name: "Plan one good thing",
				steps: ["Pick a day before Friday", "Put something you like in it"],
				whenToUse: "When the week looks like only work",
			},
			{
				howToTell: "It feels lighter once it's said",
				kind: "vent",
				name: "Say what you're dreading",
				steps: [],
				whenToUse: "When you can't tell what's bothering you",
			},
		],
		name: "Sunday, softer",
		needs: [SUNDAY_DREAD],
		partner: "Slow Mondays",
	},
	{
		coverKey: "clay",
		forWhen: "The first weeks after a breakup",
		items: [
			{
				contentKey: "make_room",
				howToTell: "It hurts, and you can still breathe with it",
				kind: "exercise",
				name: "Make room for it",
				steps: [],
				whenToUse: "When it comes in a wave",
			},
			{
				action: { kind: "reach_out", slot: "someone who makes you laugh" },
				howToTell: "You forgot about it for a minute",
				kind: "plain",
				name: "Call someone who makes you laugh",
				steps: ["You don't have to talk about the breakup"],
				whenToUse: "When the evening feels too quiet",
			},
			{
				action: { kind: "timer", minutes: 30 },
				howToTell: "The urge to check has passed, or got smaller",
				kind: "plain",
				name: "Wait before you text",
				steps: ["Write it in your notes instead", "Read it again after"],
				whenToUse: "When you're about to message them",
			},
			{
				howToTell: "You've put words to one part of it",
				kind: "reflection",
				name: "Write what you miss",
				steps: [],
				whenToUse: "When you want to be honest about it",
			},
		],
		name: "After the breakup",
		needs: [BREAKUP, LONELINESS],
		partner: "Open Door Collective",
	},
	{
		coverKey: "fern",
		forWhen: "When you've just moved and don't know anyone yet",
		items: [
			{
				contentKey: "not_only_you",
				howToTell: "You feel a little less like the only one",
				kind: "exercise",
				name: "Not only you",
				steps: [],
				whenToUse: "When everyone else seems settled already",
			},
			{
				howToTell: "One place starts to feel familiar",
				kind: "plain",
				name: "Go to the same place twice",
				steps: ["Pick a café, a park or a library", "Go back this week"],
				whenToUse: "When every street still feels new",
			},
			{
				action: { kind: "reach_out", slot: "someone from home" },
				howToTell: "You feel like yourself again for a bit",
				kind: "plain",
				name: "Tell someone from home about your day",
				steps: ["Tell them something small and ordinary"],
				whenToUse: "When you miss being known",
			},
		],
		name: "New here",
		needs: [NEW_PLACE, LONELINESS],
		partner: "Newcomers Table",
	},
];

/** Adds the exercises the kits open that this deployment doesn't have. */
async function addMissingExercises(ctx: MutationCtx): Promise<void> {
	const opened = new Set(
		PARTNER_KITS.flatMap(({ items }) =>
			items.flatMap((i) => (i.kind === "exercise" ? [i.contentKey] : []))
		)
	);
	const missing: typeof EXERCISES = [];
	for (const exercise of EXERCISES) {
		const existing =
			opened.has(exercise.title) &&
			(await ctx.db
				.query("exercises")
				.withIndex("by_title", (q) => q.eq("title", exercise.title))
				.first());
		if (existing === null) {
			missing.push(exercise);
		}
	}
	if (missing.length > 0) {
		await ctx.runMutation(internal.exercises.seed, { exercises: missing });
	}
}

/** Explore shows no kits until the shelf has a title: gives it one if it has none. */
async function titleShelf(ctx: MutationCtx): Promise<void> {
	const config = await shelfConfig(ctx);
	if (config?.title) {
		return;
	}
	const words = {
		line: "Small things that help, put together by people who know",
		title: "Kits for hard weeks",
		updatedAt: Date.now(),
		updatedBy: SEEDED_BY,
	};
	if (config) {
		await ctx.db.patch("kit_shelf_config", config._id, words);
	} else {
		await ctx.db.insert("kit_shelf_config", { ...words, seasonPick: [] });
	}
}

/** The names of the partner kits on the shelf, each with its partner. */
async function shelvedPartnerKits(ctx: MutationCtx): Promise<Set<string>> {
	const shelved = new Set<string>();
	// Picked by hand and off production, so there are few.
	const listed = ctx.db
		.query("kits")
		.withIndex("by_shelf_and_rank", (q) => q.eq("shelf", "listed"));
	for await (const kit of listed) {
		if (kit.credit?.kind === "partner" && kit.liveVersionId) {
			const version = await ctx.db.get("kit_versions", kit.liveVersionId);
			shelved.add(`${kit.credit.name}: ${version?.name}`);
		}
	}
	return shelved;
}

export const run = internalMutation({
	args: {},
	handler: async (ctx) => {
		if (process.env.CONVEX_ENV === "production") {
			throw new ConvexError({
				code: "invalid_seed",
				message: "Example kits don't go on the production shelf.",
			});
		}
		const shelved = await shelvedPartnerKits(ctx);
		await addMissingExercises(ctx);
		// A need the team already added under another slug keeps theirs.
		const byLabel = new Map(
			(await curatedNeeds(ctx)).map((n) => [n.label.toLowerCase(), n])
		);
		const added: string[] = [];
		const skipped: string[] = [];
		for (const { partner, ...kit } of PARTNER_KITS) {
			const name = `${partner}: ${kit.name}`;
			if (shelved.has(name)) {
				skipped.push(name);
				continue;
			}
			const needs = kit.needs.map(({ label, slug }) => ({
				label,
				slug: byLabel.get(label.toLowerCase())?.slug ?? slug,
			}));
			await shelveKit(
				ctx,
				{ ...kit, needs },
				{ credit: { kind: "partner", name: partner }, makerType: "partner" }
			);
			added.push(name);
		}
		await titleShelf(ctx);
		return { added, skipped };
	},
	returns: v.object({
		added: v.array(v.string()),
		skipped: v.array(v.string()),
	}),
});

import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { becomeXolacer } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";

type Row = Doc<"xolacer_conversations">;

const DAY = 86_400_000;

export const declare = (who: SeededUser, dateOfBirth = "1990-05-01") =>
	who.t.mutation(api.age.declarations.declare, {
		dateOfBirth,
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

/** An adult and a Xolacer who have never talked. */
export async function strangers() {
	const seeker = await asNewUser(1);
	const xolacer = await asNewUser(2, seeker.root);
	await declare(seeker);
	await becomeXolacer(xolacer);
	return { root: seeker.root, seeker, xolacer };
}

/** Xolace has stopped them from chatting: for good, or for a day. */
export const stopped = (
	{ profileId, root }: SeededUser,
	kind: Doc<"moderation_restrictions">["kind"] = "ban"
) =>
	root.run((ctx) =>
		ctx.db.insert("moderation_restrictions", {
			by: "staff",
			createdAt: 0,
			kind,
			profileId,
			...(kind === "restrict" ? { until: Date.now() + DAY } : {}),
		})
	);

/** `count` others, each with a chat of this standing with this person, who is on this side of it. */
export const seedWith = (
	{ profileId, root }: SeededUser,
	side: "userProfileId" | "xolacerProfileId",
	count: number,
	row: Partial<Row>
) =>
	root.run(async (ctx) => {
		const user = await ctx.db.query("users").first();
		if (!user) {
			throw new Error("No user");
		}
		const { _creationTime, _id, ...profile } =
			(await ctx.db.get("emotional_profiles", user.emotionalProfileId)) ?? {};
		for (let n = 0; n < count; n++) {
			const other = await ctx.db.insert(
				"emotional_profiles",
				profile as Doc<"emotional_profiles">
			);
			const { _creationTime: _made, _id: _user, ...account } = user;
			await ctx.db.insert("users", {
				...account,
				emotionalProfileId: other,
				tokenIdentifier: `seeded|${other}`,
			});
			await ctx.db.insert("xolacer_conversations", {
				requestedAt: Date.now(),
				status: "open",
				userProfileId: other,
				xolacerProfileId: other,
				...row,
				[side]: profileId,
			});
		}
	});

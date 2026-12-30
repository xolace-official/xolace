import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { ban, restrict } from "../chat/moderation/sanctions";
import { becomeXolacer, openChat as openPlainChat } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { phoneOf, registerPushes } from "./push.helpers";

/** What native push code sends and is told (`chat/pushRoutes.ts`), as it does it: by `fetch`. */

type Root = SeededUser["root"];
export type Chat = Awaited<ReturnType<typeof openChat>>;

export const tokenOf = (phone: string) => `ExponentPushToken[${phone}]`;

export const issue = ({ t }: Pick<SeededUser, "t">, phone: string) =>
	t.action(api.notifications.issuePreviewCredential, {
		pushToken: tokenOf(phone),
	});

/** Their phone's credential, where one must be given. */
export async function credentialOf(who: SeededUser, phone: string) {
	const issued = await issue(who, phone);
	if (!issued) {
		throw new Error("No credential was issued");
	}
	return issued.credential;
}

/** The seeker is "Camper AB12" and the Xolacer "River", each with a v1 phone and its credential. */
export async function openChat() {
	const chat = await openPlainChat();
	registerPushes(chat.root);
	// What told them that it opened, or it would run once a test lets time go by.
	await chat.root.run(async (ctx) => {
		const jobs = await ctx.db.system.query("_scheduled_functions").collect();
		await Promise.all(jobs.map(({ _id }) => ctx.scheduler.cancel(_id)));
	});
	await phoneOf(chat.seeker, "seeker", "2.0.0");
	await phoneOf(chat.xolacer, "xolacer", "2.0.0");
	return {
		...chat,
		seekerKey: await credentialOf(chat.seeker, "seeker"),
		xolacerKey: await credentialOf(chat.xolacer, "xolacer"),
	};
}

let keys = 0;
/** Held for its check, until `release`. */
export async function write(
	{ t }: SeededUser,
	conversationId: Id<"chat_conversations">,
	text = "Hello there"
) {
	keys += 1;
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text,
	});
	return itemId;
}

/** As the real check does once its time is up. */
export const release = (root: Root, itemId: Id<"chat_items">) =>
	root.mutation(internal.chat.moderation.check.failOpen, { itemId });

/** A message from the Xolacer that the seeker has. */
export async function said(
	{ conversationId, root, xolacer }: Chat,
	text?: string
) {
	const itemId = await write(xolacer, conversationId, text);
	await release(root, itemId);
	return itemId;
}

export async function post(
	root: Root,
	route: "preview" | "reply",
	credential: string | null,
	body: unknown
) {
	const response = await root.fetch(`/chat/push/${route}`, {
		body: typeof body === "string" ? body : JSON.stringify(body),
		headers:
			credential === null ? {} : { Authorization: `Device ${credential}` },
		method: "POST",
	});
	return { answer: await response.json(), status: response.status };
}

export const preview = (
	root: Root,
	credential: string | null,
	itemId: string
) => post(root, "preview", credential, { itemId });

/** Another chat beside theirs, with someone else, and between two others unless given a seeker. */
export async function openOther(
	{ root }: Pick<Chat, "root">,
	given?: SeededUser
) {
	const seeker = given ?? (await asNewUser(11, root));
	const xolacer = await asNewUser(12, root);
	await becomeXolacer(xolacer);
	const chat = await openPlainChat({ seeker, xolacer });
	return { ...chat, seekerKey: "", xolacerKey: "" };
}

/** Staff ban the seeker over a report, or stop them for an hour. */
export const stopSeeker = (
	{ root, seeker: { profileId } }: Pick<Chat, "root" | "seeker">,
	how: "ban" | "restrict"
) =>
	root.run(async (ctx) => {
		const now = Date.now();
		const reportId = await ctx.db.insert("moderation_reports", {
			createdAt: now,
			priority: "normal",
			reason: "harassment",
			source: "member",
			status: "open",
			subjectProfileId: profileId,
		});
		await (how === "ban"
			? ban(ctx, profileId, { now, reportId })
			: restrict(ctx, profileId, { now, reportId, until: now + 3_600_000 }));
	});

import type { Workpool } from "@convex-dev/workpool";
import type { Value } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { emailAdapter } from "./email/adapter";
import {
	outreachEmailPool,
	outreachPushPool,
	outreachTelegramPool,
} from "./pools";
import { pushAdapter } from "./push";
import { telegramAdapter } from "./telegram/adapter";
import type { OutreachChannel } from "./validators";

interface AdapterBase {
	afterLost?: (
		ctx: MutationCtx,
		receipt: { providerChatId?: string; providerMessageId?: string },
		sentSince: number
	) => Promise<void>;
	afterSent?: (
		ctx: MutationCtx,
		deliveryId: Id<"outreach_deliveries">,
		sentSince?: number
	) => Promise<void>;
	channel: OutreachChannel;
	configured: (ctx: QueryCtx) => boolean | Promise<boolean>;
	deliveryMode: "push" | "pull";
	pool: Workpool;
}

export type MutationAdapter = AdapterBase & {
	runtime?: "mutation";
	send: (
		ctx: MutationCtx,
		delivery: Doc<"outreach_deliveries">,
		outreach: Doc<"outreach">
	) => Promise<DeliveryReceipt>;
};

export type ActionAdapter<Prepared extends Value = Value> = AdapterBase & {
	runtime: "action";
	prepare: (
		ctx: MutationCtx,
		delivery: Doc<"outreach_deliveries">,
		outreach: Doc<"outreach">
	) => Promise<Prepared>;
	send: (ctx: ActionCtx, prepared: Prepared) => Promise<DeliveryReceipt>;
};

export type ChannelAdapter = MutationAdapter | ActionAdapter;

function actionAdapter<Prepared extends Value>(
	adapter: ActionAdapter<Prepared>
): ActionAdapter {
	return {
		...adapter,
		send: (ctx, prepared) => adapter.send(ctx, prepared as Prepared),
	};
}

export interface DeliveryReceipt {
	notificationLogId?: Doc<"outreach_deliveries">["notificationLogId"];
	providerChatId?: string;
	providerMessageId?: string;
}

export const ADAPTERS: Partial<Record<OutreachChannel, ChannelAdapter>> = {
	email: actionAdapter({ ...emailAdapter, pool: outreachEmailPool }),
	push: { ...pushAdapter, pool: outreachPushPool },
	telegram: actionAdapter({ ...telegramAdapter, pool: outreachTelegramPool }),
};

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

/**
 * The adapter seam (#760). An adapter delivers one outreach on one channel
 * and writes no copy: the outreach carries it. It throws a `ChannelError`
 * (`channelError.ts`) when it can't.
 *
 * A channel whose provider is a database write (push, through its component)
 * sends inside the delivery mutation. One that calls an outside API (Telegram)
 * runs as an action: `prepare` decides what to send inside the mutation that
 * claims the delivery, and `send` makes the call.
 */
interface AdapterBase {
	/**
	 * A send that went out after its delivery row was removed (a wipe or
	 * account deletion drained it meanwhile): the message is still out there.
	 */
	afterLost?: (
		ctx: MutationCtx,
		receipt: { providerChatId?: string; providerMessageId?: string },
		sentSince: number
	) => Promise<void>;
	/**
	 * After the send is recorded, in the same transaction. `sentSince` is when
	 * the send began, for an action adapter.
	 */
	afterSent?: (
		ctx: MutationCtx,
		deliveryId: Id<"outreach_deliveries">,
		sentSince?: number
	) => Promise<void>;
	channel: OutreachChannel;
	/** Whether this deployment can use the channel at all (a bot token…). */
	configured: (ctx: QueryCtx) => boolean | Promise<boolean>;
	/** `pull` (the client fetches, e.g. a CLI) is reserved; none is built. */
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

/**
 * An action adapter for the registry. What `prepare` returns comes back to
 * `send` unchanged (through `claimForAction`), so the one narrowing is here.
 */
function actionAdapter<Prepared extends Value>(
	adapter: ActionAdapter<Prepared>
): ActionAdapter {
	return {
		...adapter,
		send: (ctx, prepared) => adapter.send(ctx, prepared as Prepared),
	};
}

/** What a successful send leaves on the delivery row. */
export interface DeliveryReceipt {
	notificationLogId?: Doc<"outreach_deliveries">["notificationLogId"];
	providerChatId?: string;
	providerMessageId?: string;
}

/**
 * Channels with an adapter. A channel missing here is `not_configured`.
 * An adapter imports only types from this module, never a value: every
 * Convex module is a bundle entry, so a runtime import back here can build
 * this before the adapter it spreads exists (`adapters.test.ts`).
 */
export const ADAPTERS: Partial<Record<OutreachChannel, ChannelAdapter>> = {
	email: actionAdapter({ ...emailAdapter, pool: outreachEmailPool }),
	push: { ...pushAdapter, pool: outreachPushPool },
	telegram: actionAdapter({ ...telegramAdapter, pool: outreachTelegramPool }),
};

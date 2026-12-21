// PROTOTYPE (throwaway, #1271). The variants, in switcher order.
import type { ComponentType } from "react";
import type { MessageRow, Row } from "../proto-model";
import type { Variant } from "../use-proto-thread";
import { BlendBubble, BlendRow } from "./blend";
import { CalmBubble, CalmRow } from "./calm";
import { IMessageBubble, IMessageRow } from "./imessage";
import { SignalBubble, SignalRow } from "./signal";

export interface VariantKit {
	Bubble: ComponentType<{ row: MessageRow }>;
	key: Variant;
	label: string;
	Row: ComponentType<{ row: Row }>;
}

export const VARIANTS: VariantKit[] = [
	{
		Bubble: IMessageBubble,
		key: "imessage",
		label: "A · iMessage",
		Row: IMessageRow,
	},
	{
		Bubble: SignalBubble,
		key: "signal",
		label: "B · WhatsApp",
		Row: SignalRow,
	},
	{ Bubble: CalmBubble, key: "calm", label: "C · Xolace calm", Row: CalmRow },
	{ Bubble: BlendBubble, key: "blend", label: "D · Blend", Row: BlendRow },
];

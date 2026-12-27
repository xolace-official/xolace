import { useState } from "react";
import { type SharedValue, useSharedValue } from "react-native-reanimated";
import type { MessageRow, TimelineRow } from "../timeline/rows";
import type { Box, MenuLayout, Spot } from "./menu-layout";
import { type Offers, offersOf, stillOffers } from "./offers";

/** The finger that opened the menu, for as long as it stays down. Followed on the UI thread. */
export interface Pointer {
	/** What it is on. */
	hover: SharedValue<Spot | null>;
	/** The open menu, from `aroundBubble`. */
	layout: SharedValue<MenuLayout | null>;
	/** What it was on as it let go. */
	picked: SharedValue<Spot | null>;
	/** Where its bubble is on the screen, also on its way. */
	top: SharedValue<number>;
}

interface Held {
	/** When it opened, by the server's clock. */
	at: number;
	/** Where its bubble was. */
	frame: Box;
	/** Its row's. */
	id: string;
	offers: Offers;
	/** What it said. */
	text: string;
}

/** What a message needs to open the menu. It stays the same, so opening redraws no row. */
export interface Hold {
	open: (held: Held) => void;
	pointer: Pointer;
}

export interface OpenMenu extends Held {
	row: MessageRow;
}

export interface MessageMenuState {
	close: () => void;
	hold: Hold;
	menu: OpenMenu | null;
}

/**
 * The message whose menu is open. The menu goes with what it offers: once the message is deleted
 * or the chat ends, nothing in it could be done. It goes with the words too: new ones don't fit the
 * copy it holds, and what they were about to do was about the old ones. What is new to offer waits
 * for the next hold, so that no row moves under a finger, and Edit stays as its time runs out: the
 * server says so then.
 */
export function useMessageMenu(
	rows: TimelineRow[],
	canSend: boolean
): MessageMenuState {
	const [held, setHeld] = useState<Held | null>(null);
	const hover = useSharedValue<Spot | null>(null);
	const layout = useSharedValue<MenuLayout | null>(null);
	const picked = useSharedValue<Spot | null>(null);
	const top = useSharedValue(0);
	const row = held && rows.find(({ id }) => id === held.id);
	const menu: OpenMenu | null =
		held &&
		row?.kind === "message" &&
		row.text === held.text &&
		stillOffers(offersOf(row, canSend, held.at), held.offers)
			? { ...held, row }
			: null;
	if (held && !menu) {
		setHeld(null);
	}
	const hold: Hold = {
		open: setHeld,
		pointer: { hover, layout, picked, top },
	};
	return { close: () => setHeld(null), hold, menu };
}

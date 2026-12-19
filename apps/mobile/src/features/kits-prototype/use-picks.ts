// PROTOTYPE (#1191): candidates plus which are picked, for B and D. Edits stick to the
// candidate, picked or not. Throwaway.
import { useState } from "react";
import {
	type MakePath,
	MY_TOOL_CHOICES,
	type ProtoItem,
	seedDraft,
	XOLACE_CONTENT,
} from "./fixtures";

export interface Picks {
	add: (i: ProtoItem) => void;
	isPicked: (i: ProtoItem) => boolean;
	items: ProtoItem[];
	mine: ProtoItem[];
	pickKeys: (keys: string[]) => void;
	toggle: (i: ProtoItem) => void;
	update: (i: ProtoItem) => void;
	xolace: ProtoItem[];
}

export function candidatesFor(from: MakePath): {
	mine: ProtoItem[];
	xolace: ProtoItem[];
} {
	const mine =
		from === "remix"
			? seedDraft("remix").items
			: MY_TOOL_CHOICES.map((t) => ({ ...t }));
	const xolace = XOLACE_CONTENT.filter(
		(x) => !mine.some((m) => m.kind === x.kind && m.name === x.name)
	).map((x) => ({
		...x,
	}));
	return { mine, xolace };
}

/** Starts with the path's own items picked: your tools, or the kit being remixed. */
export function usePicks(from: MakePath): Picks {
	const start = candidatesFor(from);
	const [pool, setPool] = useState<ProtoItem[]>([
		...start.mine,
		...start.xolace,
	]);
	const [picked, setPicked] = useState<string[]>(
		from === "scratch" ? [] : start.mine.map((m) => m.key)
	);
	return {
		add: (i) => {
			setPool((p) => [...p, i]);
			setPicked((p) => [...p, i.key].slice(0, 8));
		},
		isPicked: (i) => picked.includes(i.key),
		items: picked
			.map((k) => pool.find((p) => p.key === k))
			.filter((i): i is ProtoItem => Boolean(i)),
		mine: pool.filter((p) => !p.key.startsWith("x-")),
		pickKeys: setPicked,
		toggle: (i) =>
			setPicked((p) =>
				p.includes(i.key)
					? p.filter((k) => k !== i.key)
					: [...p, i.key].slice(0, 8)
			),
		update: (i) => setPool((p) => p.map((x) => (x.key === i.key ? i : x))),
		xolace: pool.filter((p) => p.key.startsWith("x-")),
	};
}

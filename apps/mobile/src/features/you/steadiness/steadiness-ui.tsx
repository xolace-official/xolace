import { createContext, type ReactNode, use, useState } from "react";
import { Presets } from "react-native-pulsar";
import {
	type Domain,
	type PartView,
	tapOf,
} from "@/features/you/steadiness/steadiness-model";
import { playSoftPress } from "@/lib/haptics";

export type PartsView = "grid" | "list";

export interface SteadinessStart {
	open?: Domain;
	peek?: Domain;
	picked?: Domain;
	toParts?: boolean;
	view?: PartsView;
}

interface SteadinessUi {
	open: Domain | null;
	peek: Domain | null;
	picked: Domain | null;
	setView: (view: PartsView) => void;
	tap: (
		part: PartView,
		access: { plus: boolean; doors: boolean },
		current: Domain | null
	) => void;
	toParts: boolean;
	view: PartsView;
}

const Context = createContext<SteadinessUi | null>(null);

export function SteadinessUiProvider({
	start,
	children,
}: {
	start?: SteadinessStart;
	children: ReactNode;
}) {
	const [view, setViewState] = useState<PartsView>(start?.view ?? "grid");
	const [picked, setPicked] = useState<Domain | null>(start?.picked ?? null);
	const [open, setOpen] = useState<Domain | null>(start?.open ?? null);
	const [peek, setPeek] = useState<Domain | null>(start?.peek ?? null);
	const value: SteadinessUi = {
		open,
		peek,
		picked,
		setView: (next) => {
			Presets.System.selection();
			setViewState(next);
			setOpen(null);
		},
		tap: (part, { plus, doors }, current) => {
			switch (tapOf(part, plus, view, doors)) {
				case "select":
					if (part.domain !== current) {
						Presets.flick();
						setPicked(part.domain);
					}
					return;
				case "toggle-open":
					if (open !== part.domain) {
						Presets.flick();
					}
					setOpen(open === part.domain ? null : part.domain);
					return;
				case "toggle-peek":
					if (peek !== part.domain) {
						playSoftPress();
					}
					setPeek(peek === part.domain ? null : part.domain);
					return;
				default:
					return;
			}
		},
		toParts: start?.toParts ?? false,
		view,
	};
	return <Context value={value}>{children}</Context>;
}

export function useSteadinessUi(): SteadinessUi {
	const value = use(Context);
	if (!value) {
		throw new Error("useSteadinessUi outside SteadinessUiProvider");
	}
	return value;
}

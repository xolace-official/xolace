import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { COPY } from "../copy";
import type { CardRow, TrailTwig } from "../kindling-model";
import {
	FinishRow,
	OfferRow,
	PassedRow,
	TendedRow,
	WaitingRow,
} from "./card-row";

export interface CardHandlers {
	onAct: (i: number) => void;
	onAgain: (i: number) => void;
	onBack: () => void;
	onBrowse: (i: number) => void;
	/** Make one for this (#1010): the composer, prefilled for the twig. */
	onMake: (i: number) => void;
	/** The card shows Make one for this (#1011), by the twig's id. */
	onOfferShown: (twigId: string) => void;
	/** The twig's own piece, once it's ready (#1010). */
	onPlayPiece: (i: number, again: boolean) => void;
	onSkip: (i: number) => void;
	onUndo: () => void;
}

/** Rows a waiting twig shows, with its links above them. */
export const WAITING: readonly CardRow[] = ["wait", "offer", "yours"];

interface At {
	h: CardHandlers;
	id: number;
	matching: string | null;
	twig: TrailTwig | undefined;
}

/** The card's buttons for a row: a waiting twig's, Make's (#1010), tended, passed or the end. */
export function rowFor(r: CardRow, { twig, id, matching, h }: At): ReactNode {
	if (!twig || r === "all") {
		return <FinishRow onBack={h.onBack} />;
	}
	if (r === "wait") {
		return (
			<WaitingRow
				action={twig.action}
				matching={matching === twig.id}
				onAct={() => h.onAct(id)}
				onSkip={() => h.onSkip(id)}
			/>
		);
	}
	if (r === "offer") {
		return (
			<OfferRow
				action={twig.action}
				onAct={() => h.onAct(id)}
				onMake={() => h.onMake(id)}
			/>
		);
	}
	if (r === "yours") {
		return (
			<WaitingRow
				action={COPY.make.playYours}
				matching={false}
				onAct={() => h.onPlayPiece(id, false)}
				onSkip={() => h.onSkip(id)}
			/>
		);
	}
	if (r === "done") {
		// Its piece, once there is one, is what Play again plays (#1010).
		const yours = twig.make.kind === "ready";
		return (
			<TendedRow
				again={twig.again}
				onAgain={() => (yours ? h.onPlayPiece(id, true) : h.onAgain(id))}
			/>
		);
	}
	return <PassedRow onUndo={r === "undo" ? h.onUndo : undefined} />;
}

interface Link {
	label: string;
	onPress: () => void;
}

/** Not for me beside a loose match's two buttons; the track beside its piece (#1010). */
export function otherLink(
	twig: TrailTwig,
	row: CardRow,
	id: number,
	h: CardHandlers
): Link | null {
	if (row === "offer") {
		return { label: COPY.notForMe, onPress: () => h.onSkip(id) };
	}
	if (row === "yours") {
		return { label: COPY.make.orPlay(twig.title), onPress: () => h.onAct(id) };
	}
	return null;
}

/** A waiting twig's links: Browse more like this, and Make's other choice (#1010). */
export function CardLinks({
	browse,
	other,
}: {
	browse: (() => void) | null;
	other: Link | null;
}) {
	if (!(browse || other)) {
		return null;
	}
	return (
		<View className="mt-2 flex-row items-center justify-between gap-3">
			{browse ? (
				<PressScale
					accessibilityRole="link"
					className="shrink py-1"
					onPress={browse}
				>
					<AppText color="accent" variant="footnote" weight="semibold">
						{COPY.browseMore}
					</AppText>
				</PressScale>
			) : (
				<View />
			)}
			{other ? (
				<PressScale
					accessibilityRole="link"
					className="shrink py-1"
					onPress={other.onPress}
				>
					<AppText
						color="muted"
						numberOfLines={1}
						variant="footnote"
						weight="semibold"
					>
						{other.label}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}

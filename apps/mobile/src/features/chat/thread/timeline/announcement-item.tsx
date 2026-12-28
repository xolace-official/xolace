import { useRef } from "react";
import { View, type ViewInstance } from "react-native";
import { COPY } from "../../copy";
import { HoldTarget } from "../menu/hold-target";
import type { Action } from "../menu/offers";
import { openMenuOver } from "../menu/open-menu";
import { ACTIONS } from "../menu/panel";
import type { Hold } from "../menu/use-message-menu";
import { useThreadScreen } from "../thread-data";
import { AnnouncementCard } from "./announcement-card";
import type { Announcement, MessageRow } from "./rows";

const { link: LINK, spoken } = COPY.announcements;
const COPIES = [{ label: ACTIONS.copy.label, name: "copy" }];
/** Both: iOS asks for the first as it is double-tapped, Android for the second. */
const OPENS = [{ name: "activate" }];

/** What Xolace told everyone, which can be held to copy it. */
export function AnnouncementItem({
	announcement,
	hold,
	onAct,
	row,
}: {
	announcement: Announcement;
	hold: Hold;
	onAct: (action: Action, row: MessageRow) => void;
	row: MessageRow;
}) {
	const card = useRef<ViewInstance>(null);
	const { runs, title } = announcement;
	return (
		<View className="mt-3 px-gutter">
			<HoldTarget
				enabled
				onHold={() => openMenuOver(card.current, row, false, hold)}
				pointer={hold.pointer}
			>
				<View ref={card} testID="announcement">
					<View
						accessibilityActions={COPIES}
						accessibilityLabel={spoken(
							title,
							runs.map(({ words }) => words).join(""),
							row.time
						)}
						accessible
						onAccessibilityAction={() => onAct("copy", row)}
					>
						<AnnouncementCard announcement={announcement} time={row.time} />
					</View>
					<SpokenLinks announcement={announcement} />
				</View>
			</HoldTarget>
		</View>
	);
}

/**
 * The links again, side by side at the foot of the card, for a screen reader alone: one inside a
 * text can't say where it leads. A finger goes through them.
 */
function SpokenLinks({
	announcement: { runs },
}: {
	announcement: Announcement;
}) {
	const { actions } = useThreadScreen();
	return (
		<View
			className="absolute right-0 bottom-0 left-0 h-9 flex-row"
			pointerEvents="none"
		>
			{runs.map(({ at, link, words }) =>
				link ? (
					<View
						accessibilityActions={OPENS}
						accessibilityHint={
							link.kind === "screen" ? LINK.inside : LINK.outside
						}
						accessibilityLabel={words}
						accessibilityRole="link"
						accessible
						className="flex-1"
						key={at}
						onAccessibilityAction={() => actions.openLink(link)}
						onAccessibilityTap={() => actions.openLink(link)}
					/>
				) : null
			)}
		</View>
	);
}

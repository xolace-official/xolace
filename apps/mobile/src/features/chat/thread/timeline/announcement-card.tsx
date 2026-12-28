import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import type { Announcement, MessageRow } from "./rows";

/** What Xolace told everyone: a card as wide as the thread, with its links in its words. */
export function AnnouncementCard({
	announcement: { runs, title },
	row: { edited, time },
}: {
	announcement: Announcement;
	row: Pick<MessageRow, "edited" | "time">;
}) {
	const { actions } = useThreadScreen();
	return (
		<View
			className="w-full gap-1.5 rounded-card bg-surface-secondary p-4"
			style={{ borderCurve: "continuous" }}
		>
			{title ? <AppText variant="headline">{title}</AppText> : null}
			<AppText variant="body">
				{runs.map(({ at, link, words }) =>
					link ? (
						<AppText
							className="underline"
							color="accentInk"
							key={at}
							onPress={() => actions.openLink(link)}
							suppressHighlighting={false}
							variant="body"
						>
							{words}
						</AppText>
					) : (
						words
					)
				)}
			</AppText>
			<AppText color="muted" variant="caption">
				{[time, ...(edited ? [COPY.edited] : [])].join(" · ")}
			</AppText>
		</View>
	);
}

import type { ReactNode } from "react";
import {
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../copy";
import { ASKING } from "./copy";
import { FooterButton } from "./footer-button";
import { RefusalNote } from "./refusal-note";
import { useXolacerScreen, type XolacerScreenData } from "./xolacer-data";

const TEXT = ASKING.footer;
/** Of the screen, at the largest text. It scrolls past that. */
const MOST = 0.5;
const BELOW = 12;

type Ready = Extract<XolacerScreenData["state"], { phase: "ready" }>;
type Props = Pick<Ready, "blocking" | "footer" | "needs" | "sending">;

/** Pinned under a Xolacer's page: what they can do now, or why they can't. */
export function PageFooter({ blocking, footer, needs, sending }: Props) {
	const { height } = useWindowDimensions();
	const insets = useSafeAreaInsets();
	return (
		<View
			className="border-separator bg-background"
			style={{
				borderTopWidth: StyleSheet.hairlineWidth,
				maxHeight: height * MOST,
			}}
		>
			<ScrollView
				alwaysBounceVertical={false}
				className="grow-0"
				contentContainerClassName="gap-3 px-gutter pt-4"
				contentContainerStyle={{ paddingBottom: insets.bottom + BELOW }}
			>
				<Says
					blocking={blocking}
					footer={footer}
					needs={needs}
					sending={sending}
				/>
				{footer.kind === "ask" || footer.kind === "sent" ? (
					<Note>{needs}</Note>
				) : null}
			</ScrollView>
		</View>
	);
}

function Says({ blocking, footer, needs, sending }: Props) {
	const { actions } = useXolacerScreen();
	switch (footer.kind) {
		case "ask":
			return (
				<>
					<Note>{footer.note}</Note>
					<FooterButton
						busy={sending}
						disabled={blocking}
						label={footer.label}
						needs={needs}
						onPress={actions.ask}
						testID="xolacer-ask"
					/>
				</>
			);
		case "chat":
			return (
				<>
					<Note>{footer.note}</Note>
					<FooterButton
						label={TEXT.open}
						onPress={actions.openChat}
						testID="xolacer-open-chat"
					/>
				</>
			);
		case "refused":
			return <RefusalNote onWay={actions.take} refusal={footer} />;
		case "sent":
			return (
				<View className="items-center gap-1 pb-1" testID="xolacer-sent">
					<AppText
						accessibilityLabel={footer.spoken}
						center
						variant="body"
						weight="semibold"
					>
						{footer.text}
					</AppText>
					<Note>{footer.note}</Note>
				</View>
			);
		default:
			return (
				<>
					<Note>{ASKING.page.self}</Note>
					<FooterButton
						label={COPY.xolacer.edit}
						onPress={actions.edit}
						testID="xolacer-edit"
					/>
				</>
			);
	}
}

const Note = ({ children }: { children?: ReactNode }) =>
	children ? (
		<AppText center color="muted" variant="footnote">
			{children}
		</AppText>
	) : null;

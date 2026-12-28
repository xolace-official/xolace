import { type ReactNode, useEffect, useRef } from "react";
import {
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { announce } from "@/lib/announce";
import { COPY } from "../copy";
import type { Footer } from "./ask-model";
import { ASKING } from "./copy";
import { FooterButton } from "./footer-button";
import { RefusalNote } from "./refusal-note";
import { useXolacerScreen, type XolacerScreenData } from "./xolacer-data";

const TEXT = ASKING.footer;
/** Of the screen, at the largest text. It scrolls past that. */
const MOST = 0.5;
const BELOW = 12;

type Ready = Extract<XolacerScreenData["state"], { phase: "ready" }>;
type Props = Pick<Ready, "footer" | "needs" | "sending">;

/** Pinned under a Xolacer's page: what they can do now, or why they can't. */
export function PageFooter({ footer, needs, sending }: Props) {
	const { height } = useWindowDimensions();
	const insets = useSafeAreaInsets();
	useSaid(footer, needs !== undefined);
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
				<Says footer={footer} needs={needs} sending={sending} />
				{footer.kind === "ask" || footer.kind === "sent" ? (
					<Note>{needs}</Note>
				) : null}
			</ScrollView>
		</View>
	);
}

/** Tells a screen reader when the answer changes under them, as they read. */
function useSaid(footer: Footer, connecting: boolean) {
	const last = useRef(footer.kind);
	const says = sayingOf(footer);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that this Xolacer can no longer be asked, or has accepted.
	useEffect(() => {
		if (connecting || last.current === footer.kind) {
			return;
		}
		last.current = footer.kind;
		if (says) {
			announce(says, { queue: true });
		}
	}, [connecting, footer.kind, says]);
}

/** Nothing of a request they have just sent, which has a toast. */
function sayingOf(footer: Footer): string | undefined {
	if (footer.kind === "refused") {
		return `${footer.title}. ${footer.body}`;
	}
	return footer.kind === "chat" ? TEXT.open : undefined;
}

function Says({ footer, needs, sending }: Props) {
	const { actions } = useXolacerScreen();
	switch (footer.kind) {
		case "ask":
			return (
				<>
					<Note>{footer.note}</Note>
					<FooterButton
						busy={sending}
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
			return (
				<RefusalNote
					onWay={(way) =>
						way === "chats" ? actions.seeChats() : actions.findOthers()
					}
					refusal={footer}
				/>
			);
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

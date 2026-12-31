import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack } from "@/components/shared/back-button";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import { Bar, NamePill } from "./bar";
import { Face } from "./face";
import { NameMenu } from "./name-menu";

const HEIGHT = 100;
const FADE_BELOW = 28;
/** Glass needs a near-solid page behind it; the solid pills only a light one, or it reads as fog. */
const FADE = isLiquidGlassAvailable()
	? { alphas: [1, 0.95, 0], locations: [0, 0.7, 1] as const }
	: { alphas: [0.88, 0.55, 0], locations: [0, 0.55, 1] as const };

/** How far below the top of the screen the thread starts. */
export const headerHeight = (topInset: number) => topInset + HEIGHT;

/** The connection first: what they were doing may have changed since it went. */
function spokenName(name: string, connection?: string, typing = false) {
	if (connection) {
		return `${name}. ${connection}`;
	}
	return typing ? COPY.header.typing(name) : name;
}

/** Floats over the thread, which scrolls under it. No `who` until the thread is here. */
export function ThreadHeader({
	behindMenu,
	who,
}: {
	/** A message's menu is open over it, so Android's screen reader is kept out of it. */
	behindMenu: boolean;
	who?: {
		avatarUrl?: string;
		deleted?: boolean;
		name: string;
		official?: boolean;
	};
}) {
	const insets = useSafeAreaInsets();
	const page = useTokenColor("background");
	const [top, middle, bottom] = FADE.alphas;
	return (
		<>
			<Stack.Screen options={{ headerShown: false }} />
			<View
				className="absolute top-0 right-0 left-0 z-10"
				importantForAccessibility={behindMenu ? "no-hide-descendants" : "auto"}
				pointerEvents="box-none"
				style={{ height: headerHeight(insets.top) }}
			>
				<LinearGradient
					className="absolute top-0 right-0 left-0"
					colors={[
						clearOf(page, top),
						clearOf(page, middle),
						clearOf(page, bottom),
					]}
					locations={FADE.locations}
					pointerEvents="none"
					style={{ bottom: -FADE_BELOW }}
				/>
				<View pointerEvents="box-none" style={{ marginTop: insets.top + 2 }}>
					<Bar />
					{who ? (
						<View
							className="absolute top-0 right-20 left-20 items-center"
							pointerEvents="box-none"
						>
							<Who
								deleted={who.deleted}
								name={who.name}
								official={who.official}
								photoUrl={who.avatarUrl}
							/>
						</View>
					) : null}
				</View>
			</View>
		</>
	);
}

/** Tapping it opens what they can do with the chat, once it is known what they did. */
function Who({
	deleted,
	name,
	official,
	photoUrl,
}: {
	deleted?: boolean;
	name: string;
	official?: boolean;
	photoUrl?: string;
}) {
	const { actions, state } = useThreadScreen();
	const { connected, connection, own, typing } = state;
	const spoken = spokenName(
		official ? COPY.announcements.verified : name,
		connection,
		typing
	);
	const who = (
		<View className="items-center">
			<Face
				deleted={deleted}
				name={name}
				official={official}
				photoUrl={photoUrl}
			/>
			<View className="-mt-2.5">
				<NamePill
					muted={own?.muted}
					name={name}
					official={official}
					opens={own !== undefined}
					subtitle={connection ?? (typing ? COPY.typing : undefined)}
				/>
			</View>
		</View>
	);
	if (!own) {
		return (
			<View accessibilityLabel={spoken} accessibilityRole="header" accessible>
				{who}
			</View>
		);
	}
	return (
		<NameMenu
			connected={connected}
			label={own.muted ? `${spoken}. ${COPY.muted}` : spoken}
			onAct={(act) => {
				actions.act(act);
				// It has left the list they came from.
				if (act === "archive" && connected) {
					goBack();
				}
			}}
			onOpen={(isOpen) => actions.holdRating("name menu", isOpen)}
			own={own}
		>
			{who}
		</NameMenu>
	);
}

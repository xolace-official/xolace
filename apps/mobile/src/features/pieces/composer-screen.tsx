import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CareSheet } from "@/components/shared/care-sheet";
import { Loading } from "@/components/shared/loading";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { PieceSkeleton } from "./card/piece-skeleton";
import { ThreadCard } from "./card/thread-card";
import { ComposerBar } from "./composer/composer-bar";
import { PIECES_COPY as C } from "./copy";
import { usePiecesScreen } from "./pieces-data";
import { newPieceJoined } from "./pieces-model";

/** Room under the thread for the pinned composer. */
const COMPOSER_ROOM = 170;

/**
 * The full-screen composer: the maker's pieces as a thread, newest at the
 * top, with the glass composer pinned at the bottom. A new piece joins at
 * the top, and the thread scrolls up to show it being made, however far
 * down the maker had scrolled. The thread pads under iOS's transparent
 * header itself, so scrolling to the top keeps the newest card clear of it;
 * Android's solid header already sits above the thread. Opened at a piece
 * (`focus`), it starts there instead of at the top. Words that read as a
 * crisis open the care sheet over it (#999). Offline, its price line speaks
 * for the root strip (#1009).
 */
export function ComposerScreen({ focus }: { focus?: string }) {
	const { actions, state } = usePiecesScreen();
	const { pieces } = state;
	// The price line says it's offline instead of the root strip (#1009).
	useClaimOfflineMessage();
	const reduced = useEffectiveReducedMotion();
	const header = useHeaderOptions("small");
	const headerH = useHeaderHeight();
	const insets = useSafeAreaInsets();
	const scroll = useRef<ScrollViewInstance | null>(null);
	const thread = pieces ?? [];
	// When the newest card was asked for: a later one is a new piece joining.
	const newest = thread[0]?.requestedAt;
	const seenNewest = useRef(newest);
	// biome-ignore lint/plugin/no-unreasoned-effect: scrolls the list (a native scroll view) to the top when a new piece joins.
	useEffect(() => {
		if (newPieceJoined(seenNewest.current, newest)) {
			scroll.current?.scrollTo({ animated: !reduced, y: 0 });
		}
		seenNewest.current = newest;
	}, [newest, reduced]);
	// Scrolled to `focus` once, on its first layout.
	const focused = useRef<boolean>(false);
	// The card's y inside the thread is also the offset that puts it under the header.
	const toFocus = (e: LayoutChangeEvent) => {
		if (!focused.current) {
			focused.current = true;
			scroll.current?.scrollTo({ animated: false, y: e.nativeEvent.layout.y });
		}
	};
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ ...header, title: C.composerTitle }} />
			<ScrollView
				contentContainerStyle={{
					paddingBottom: COMPOSER_ROOM + insets.bottom,
					paddingTop: header.headerTransparent ? headerH : 0,
				}}
				contentInsetAdjustmentBehavior="never"
				keyboardDismissMode="interactive"
				ref={scroll}
			>
				<View className="px-4 pt-2">
					<AppText color="subtle" variant="footnote" weight="semibold">
						{C.onlyYou}
					</AppText>
					{pieces === undefined ? (
						<Loading>
							<PieceSkeleton />
						</Loading>
					) : null}
					{thread.map((p) => (
						<View key={p._id} onLayout={p._id === focus ? toFocus : undefined}>
							<ThreadCard piece={p} />
						</View>
					))}
				</View>
			</ScrollView>
			{/* The composer rides the keyboard; the thread shrinks above it. */}
			<KeyboardSpacer />
			<ComposerBar />
			{/* Words that read as a crisis (#999): nothing made, the words kept. */}
			<CareSheet
				copy={C.care}
				from="piece"
				onClose={actions.closeCare}
				onLeave={actions.closeCare}
				open={state.care}
				reduced={reduced}
			/>
		</View>
	);
}

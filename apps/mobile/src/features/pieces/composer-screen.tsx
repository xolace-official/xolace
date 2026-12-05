import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CareSheet } from "@/components/shared/care-sheet";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { ThreadCard } from "./card/thread-card";
import { ComposerBar } from "./composer/composer-bar";
import { PIECES_COPY as C } from "./copy";
import { usePiecesScreen } from "./pieces-data";
import { followsThreadEnd } from "./pieces-model";

/** Room under the thread for the pinned composer. */
const COMPOSER_ROOM = 170;

/**
 * The full-screen composer: the maker's pieces as a thread, oldest at the
 * top, with the glass composer pinned at the bottom. The thread pads under
 * the header itself: iOS's `scrollToEnd` ignores an automatic top inset and
 * would slide a short thread up under the header. Opened at a piece
 * (`focus`), it starts there instead of at the end and stays until a new
 * piece joins, unless that piece is gone. Words that read as a crisis open
 * the care sheet over it (#999). Offline, its price line speaks for the
 * root strip (#1009).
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
	const scroll = useRef<ScrollViewInstance>(null);
	const thread = pieces ? [...pieces].reverse() : [];
	// The thread's length once it reached `focus`; null until then.
	const focusedAt = useRef<number | null>(null);
	const focusGone =
		pieces !== undefined && !thread.some((p) => p._id === focus);
	const toEnd = () => {
		if (
			followsThreadEnd({
				focus,
				focusedAt: focusedAt.current,
				focusGone,
				length: thread.length,
			})
		) {
			scroll.current?.scrollToEnd();
		}
	};
	// The card's y inside the thread is also the offset that puts it under the header.
	const toFocus = (e: LayoutChangeEvent) => {
		if (focusedAt.current === null) {
			focusedAt.current = thread.length;
			scroll.current?.scrollTo({ animated: false, y: e.nativeEvent.layout.y });
		}
	};
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ ...header, title: C.composerTitle }} />
			<ScrollView
				contentContainerStyle={{
					paddingBottom: COMPOSER_ROOM + insets.bottom,
					paddingTop: headerH,
				}}
				contentInsetAdjustmentBehavior="never"
				keyboardDismissMode="interactive"
				onContentSizeChange={toEnd}
				onLayout={toEnd}
				ref={scroll}
			>
				<View className="px-4 pt-2">
					<AppText color="subtle" variant="footnote" weight="semibold">
						{C.onlyYou}
					</AppText>
					{thread.map((p) => (
						<View key={p._id} onLayout={p._id === focus ? toFocus : undefined}>
							<ThreadCard piece={p} />
						</View>
					))}
				</View>
			</ScrollView>
			{/* The composer rides the keyboard; the thread shrinks to keep its end in view. */}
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

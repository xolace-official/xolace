import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { PieceCard } from "./card/piece-card";
import { ComposerBar } from "./composer/composer-bar";
import { PIECES_COPY as C } from "./copy";
import { usePiecesScreen } from "./pieces-data";

/** Room under the thread for the pinned composer. */
const COMPOSER_ROOM = 170;

/**
 * The full-screen composer: the maker's pieces as a thread, oldest at the
 * top, with the glass composer pinned at the bottom. The thread pads under
 * the header itself: iOS's `scrollToEnd` ignores an automatic top inset and
 * would slide a short thread up under the header.
 */
export function ComposerScreen() {
	const { pieces } = usePiecesScreen().state;
	const header = useHeaderOptions("small");
	const headerH = useHeaderHeight();
	const insets = useSafeAreaInsets();
	const scroll = useRef<ScrollViewInstance>(null);
	const thread = pieces ? [...pieces].reverse() : [];
	const toEnd = () => scroll.current?.scrollToEnd();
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
						<PieceCard key={p._id} piece={p} />
					))}
				</View>
			</ScrollView>
			{/* The composer rides the keyboard; the thread shrinks to keep its end in view. */}
			<KeyboardSpacer />
			<ComposerBar />
		</View>
	);
}

import { useEffect, useRef } from "react";
import type { ScrollViewInstance } from "react-native";
import { ScopedTheme, type ThemeName } from "uniwind";
import { FOLLOW_ACTIONS } from "@/features/settings/follow/dev/fixtures";
import { FollowProvider } from "@/features/settings/follow/follow-data";
import { FollowScreen } from "@/features/settings/follow/follow-screen";

const SETTLE_MS = 300;

export function FixtureFollow({
	atEnd = false,
	theme,
}: {
	atEnd?: boolean;
	theme?: ThemeName;
}) {
	const scroll = useRef<ScrollViewInstance>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: a dev-state timer that scrolls the fixture to its end once layout settles.
	useEffect(() => {
		if (!atEnd) {
			return;
		}
		const id = setTimeout(
			() => scroll.current?.scrollToEnd({ animated: false }),
			SETTLE_MS
		);
		return () => clearTimeout(id);
	}, [atEnd]);
	const screen = (
		<FollowProvider value={{ actions: FOLLOW_ACTIONS }}>
			<FollowScreen ref={scroll} />
		</FollowProvider>
	);
	return theme ? <ScopedTheme theme={theme}>{screen}</ScopedTheme> : screen;
}

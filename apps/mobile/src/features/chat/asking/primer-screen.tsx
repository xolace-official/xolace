import { useRef, useState } from "react";
import {
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	ScrollView,
	type ScrollViewInstance,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { ASKING } from "./copy";
import { FooterButton } from "./footer-button";
import { usePrimerScreen } from "./primer-data";
import { SheetHeader } from "./sheet-header";

const TEXT = ASKING.primer;
type PageName = keyof typeof TEXT.pages;

const ICON = 44;
const BELOW = 12;
const ICONS: Record<PageName, IconName> = {
	help: { android: "support", ios: "lifepreserver" },
	person: { android: "person", ios: "person" },
	private: { android: "lock", ios: "lock" },
};
const PAGES = ["person", "private", "help"] as const;
const LAST = PAGES.length - 1;

/** Three pages they swipe through before their first ask. The last one's button sends it. */
export function PrimerScreen() {
	const { actions, state } = usePrimerScreen();
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	const pager = useRef<ScrollViewInstance>(null);
	const [width, setWidth] = useState(0);
	const [at, setAt] = useState(0);
	const atLast = at === LAST;
	const needs = atLast ? state.needs : undefined;

	const swiped = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
		if (width > 0) {
			const page = Math.round(nativeEvent.contentOffset.x / width);
			setAt(Math.min(LAST, Math.max(0, page)));
		}
	};
	const next = () => {
		const to = Math.min(LAST, at + 1);
		pager.current?.scrollTo({ animated: !reduced, x: to * width });
		const { body, spoken, title } = TEXT.pages[PAGES[to] ?? "help"];
		announce(`${title}. ${spoken ?? body}`, { queue: true });
	};

	return (
		<>
			<SheetHeader onDone={actions.close} onHelp={actions.openHelp} />
			<View className="flex-1 bg-background">
				<ScrollView
					className="flex-1"
					contentInsetAdjustmentBehavior="never"
					horizontal
					onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
					onScroll={swiped}
					pagingEnabled
					ref={pager}
					scrollEventThrottle={32}
					showsHorizontalScrollIndicator={false}
					testID="primer-pages"
				>
					{PAGES.map((name, index) => (
						<Page key={name} name={name} shown={index === at} width={width} />
					))}
				</ScrollView>
				<View
					className="gap-4 px-gutter pt-3"
					style={{ paddingBottom: insets.bottom + BELOW }}
				>
					<Dots at={at} />
					<FooterButton
						busy={state.sending}
						label={atLast ? TEXT.send : TEXT.next}
						needs={needs}
						onPress={atLast ? actions.send : next}
						testID="primer-button"
					/>
					{needs ? (
						<AppText center color="muted" variant="detail">
							{needs}
						</AppText>
					) : null}
				</View>
			</View>
		</>
	);
}

/** Out of a screen reader's reach until it is the one shown. */
function Page({
	name,
	shown,
	width,
}: {
	name: PageName;
	shown: boolean;
	width: number;
}) {
	const accent = useTokenColor("accent-ink");
	/** The colour of the button it speaks of. */
	const help = useTokenColor("danger-ink");
	const { body, spoken, title } = TEXT.pages[name];
	return (
		<ScrollView
			accessibilityElementsHidden={!shown}
			alwaysBounceVertical={false}
			contentContainerClassName="grow items-center justify-center gap-4 px-8 pt-28 pb-6"
			importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
			style={{ width }}
		>
			<Icon
				color={name === "help" ? help : accent}
				name={ICONS[name]}
				size={ICON}
			/>
			<AppText accessibilityRole="header" center variant="title">
				{title}
			</AppText>
			<AppText accessibilityLabel={spoken} center color="muted" variant="body">
				{body}
			</AppText>
		</ScrollView>
	);
}

function Dots({ at }: { at: number }) {
	return (
		<View
			accessibilityLabel={TEXT.count(at + 1, PAGES.length)}
			accessible
			className="flex-row items-center justify-center gap-2"
		>
			{PAGES.map((name, index) => (
				<View
					className={cn(
						"size-2 rounded-full",
						index === at ? "bg-accent" : "bg-separator"
					)}
					key={name}
				/>
			))}
		</View>
	);
}

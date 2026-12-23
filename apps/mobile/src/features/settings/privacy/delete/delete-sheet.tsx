import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { DELETE_COPY as C } from "@/features/settings/privacy/copy";
import { useDeleteSheetScreen } from "@/features/settings/privacy/delete/delete-sheet-data";
import { deleteSheet } from "@/features/settings/privacy/privacy-model";
import { cn } from "@/lib/cn";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";

/**
 * What the window needs outside the lists, in points: the sheet's words and
 * buttons, and what's above it. On a short phone the lists scroll, so the
 * buttons always show.
 */
const AROUND_LISTS = 355;

function Item({ text, goes }: { text: string; goes: boolean }) {
	return (
		<View className="flex-row gap-2.5">
			<View
				className={cn(
					"mt-1.75 size-1.5 rounded-full",
					goes ? "border-[1.3px] border-danger" : "bg-foreground/35"
				)}
			/>
			<AppText className="flex-1 text-[15px] leading-5" variant="body">
				{text}
			</AppText>
		</View>
	);
}

function List({
	title,
	items,
	goes,
}: {
	title: string;
	items: readonly string[];
	goes: boolean;
}) {
	return (
		<View
			accessibilityRole="list"
			className={cn("gap-1.75 py-3", goes ? null : "border-separator border-t")}
		>
			<AppText
				accessibilityRole="header"
				className={cn(
					"text-[11px] leading-3.5 tracking-[1.21px]",
					goes ? "text-danger" : "text-foreground/50"
				)}
				variant="body"
				weight="bold"
			>
				{title.toUpperCase()}
			</AppText>
			{items.map((item) => (
				<Item goes={goes} key={item} text={item} />
			))}
		</View>
	);
}

export function DeleteSheetScreen() {
	const { state, actions } = useDeleteSheetScreen();
	const { height } = useWindowDimensions();
	const sheet = deleteSheet(
		state.kind,
		state.plus,
		Platform.OS === "android" ? "android" : "ios",
		state.kits
	);
	const left = state.deleted ? C.signOutLeft : null;
	return (
		// Flattened away, it would leave the lists the sheet's own scroll view on
		// iOS, which react-native-screens stretches over the whole sheet.
		<View className="bg-surface px-5 pt-6.5 pb-8.5" collapsable={false}>
			<AppText
				accessibilityRole="header"
				className="text-[22px] leading-7"
				variant="title"
				weight="bold"
			>
				{sheet.title}
			</AppText>
			<AppText
				className="mt-1.5 text-[15px] text-foreground/68 leading-[21.3px]"
				variant="body"
			>
				{left?.lead ?? sheet.lead}
			</AppText>
			<ScrollView
				alwaysBounceVertical={false}
				className="mt-4.5 mb-5 rounded-[18px] border-continuous bg-surface-secondary"
				contentContainerClassName="px-4 py-1"
				nestedScrollEnabled
				style={{ flexGrow: 0, maxHeight: height - AROUND_LISTS }}
			>
				<List goes items={sheet.goes} title={C.goes} />
				<List goes={false} items={sheet.stays} title={C.stays} />
			</ScrollView>
			<PressScale
				accessibilityHint={left ? undefined : C.confirmHint}
				accessibilityState={{ busy: state.busy, disabled: state.busy }}
				className={cn(
					"h-13 items-center justify-center rounded-[16px] border-continuous bg-danger",
					state.busy ? "opacity-60" : "opacity-100"
				)}
				disabled={state.busy}
				haptic={playAffirmativePress}
				onPress={actions.confirm}
			>
				<AppText
					className="text-[17px] text-danger-foreground leading-[22px]"
					variant="body"
					weight="semibold"
				>
					{state.busy ? C.working : (left?.confirm ?? sheet.confirm)}
				</AppText>
			</PressScale>
			{left ? null : (
				<PressScale
					accessibilityState={{ disabled: state.busy }}
					className={cn(
						"mt-1.5 h-12 items-center justify-center",
						state.busy ? "opacity-45" : "opacity-100"
					)}
					disabled={state.busy}
					haptic={playSoftPress}
					onPress={actions.keep}
				>
					<AppText
						className="text-[17px] text-accent leading-[22px]"
						variant="body"
						weight="medium"
					>
						{sheet.keep}
					</AppText>
				</PressScale>
			)}
		</View>
	);
}

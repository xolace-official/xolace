import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { ItemActions } from "@/features/remember/list/item-actions";
import { useRememberScreen } from "@/features/remember/remember-data";
import type { Row } from "@/features/remember/remember-model";
import { cn } from "@/lib/cn";

/** One thing Xolace keeps: its words, whose they are, and its actions once tapped. */
export function ItemRow({ row, testID }: { row: Row; testID: string }) {
	const { state, actions } = useRememberScreen();
	const open = state.open === row.id;
	return (
		<View>
			<PressScale
				accessibilityHint={open ? undefined : C.a11y.itemHint}
				accessibilityLabel={C.a11y.item(row.text, row.markLabel, row.waiting)}
				accessibilityRole="button"
				accessibilityState={{ expanded: open }}
				className="flex-row items-start gap-3 px-4 py-3"
				onPress={() => actions.toggle(row.id)}
				scaleTo={1}
				testID={testID}
			>
				<View className="flex-1">
					<AppText className="text-[16px] leading-[22px]" variant="body">
						{row.text}
					</AppText>
					<AppText
						className={cn(
							"mt-1 text-[12.5px] leading-4",
							row.mark === "guess" ? "text-accent" : "text-foreground/50"
						)}
						variant="footnote"
						weight="medium"
					>
						{row.markLabel}
					</AppText>
				</View>
				{row.waiting ? (
					<View
						accessibilityElementsHidden
						className="mt-2 size-2 rounded-full bg-accent"
						importantForAccessibility="no-hide-descendants"
						testID="remember-waiting-dot"
					/>
				) : null}
			</PressScale>
			{open ? <ItemActions row={row} /> : null}
		</View>
	);
}

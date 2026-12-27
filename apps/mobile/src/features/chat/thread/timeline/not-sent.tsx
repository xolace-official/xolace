import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { tap } from "@/lib/haptics";
import { COPY } from "../../copy";
import type { TimelineItem } from "../../item-text";
import { useThreadScreen } from "../thread-data";

/** With the text's own height, a 44-point target. */
const REACH = { bottom: 14, left: 8, right: 8, top: 14 };

/**
 * Under a message that wasn't sent: why, and what can be done with it. `again` when a tap on the
 * line sends it.
 */
export function NotSent({
	again,
	id,
	reason,
	text,
}: {
	again?: boolean;
	id: string;
	reason: string;
	text: string;
}) {
	const { actions } = useThreadScreen();
	return (
		<Why
			label={COPY.notSent.label}
			onPress={again ? () => actions.sendAgain(id) : undefined}
			reason={reason}
		>
			<Action
				label={COPY.notSent.copy}
				onPress={() => actions.copy(text)}
				testID="not-sent-copy"
			/>
			<Action
				label={COPY.notSent.delete}
				onPress={() => actions.deleteNotSent(id)}
				testID="not-sent-delete"
			/>
		</Why>
	);
}

/** Under a message the check before delivery blocked. `onEdit` is absent while they can't send. */
export function Blocked({
	onDelete,
	onEdit,
	reason,
}: {
	onDelete: () => void;
	onEdit?: () => void;
	reason: string;
}) {
	return (
		<Why label={COPY.blocked.label} reason={reason}>
			{onEdit ? (
				<Action
					label={COPY.blocked.edit}
					onPress={onEdit}
					testID="blocked-edit"
				/>
			) : null}
			<Action
				label={COPY.blocked.delete}
				onPress={onDelete}
				testID="blocked-delete"
			/>
		</Why>
	);
}

/**
 * Under a message whose change the check blocked or the server refused: the other person still has
 * the old words, and the new ones are here to copy. `onEdit` is absent once it can't be edited.
 */
export function UnsentEdit({
	itemId,
	onEdit,
	reason,
	text,
}: {
	itemId: TimelineItem["itemId"];
	onEdit?: () => void;
	reason: string;
	text: string;
}) {
	const { actions } = useThreadScreen();
	return (
		<Why label={COPY.unsentEdit.label} reason={reason}>
			{onEdit ? (
				<Action
					label={COPY.unsentEdit.edit}
					onPress={onEdit}
					testID="unsent-edit-edit"
				/>
			) : null}
			<Action
				label={COPY.notSent.copy}
				onPress={() => actions.copy(text)}
				testID="unsent-edit-copy"
			/>
			<Action
				label={COPY.unsentEdit.discard}
				onPress={() => actions.discardEdit(itemId)}
				testID="unsent-edit-discard"
			/>
		</Why>
	);
}

function Why({
	children,
	label,
	onPress,
	reason,
}: {
	children: ReactNode;
	label: string;
	onPress?: () => void;
	reason: string;
}) {
	const line = (
		<AppText className="text-right text-[12px]" color="muted" variant="caption">
			<AppText color="dangerInk" variant="caption" weight="semibold">
				{label}
			</AppText>
			{`${onPress ? " – " : " · "}${reason}`}
		</AppText>
	);
	return (
		<View className="mt-1 mb-2 max-w-[78%] items-end">
			{onPress ? (
				<PressScale
					accessibilityLabel={COPY.notSent.again}
					haptic={tap}
					hitSlop={REACH}
					onPress={onPress}
					testID="not-sent-again"
				>
					{line}
				</PressScale>
			) : (
				// The message above says this too, to a screen reader.
				<View
					accessibilityElementsHidden
					importantForAccessibility="no-hide-descendants"
				>
					{line}
				</View>
			)}
			<View className="mt-2 mb-1 flex-row gap-6">{children}</View>
		</View>
	);
}

function Action({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale haptic={tap} hitSlop={REACH} onPress={onPress} testID={testID}>
			<AppText className="text-[13px]" variant="caption" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}

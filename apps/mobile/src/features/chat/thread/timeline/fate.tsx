import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../../copy";
import type { Editable } from "../../outbox/drafts";
import { Ticks } from "../../ticks";
import { useThreadScreen } from "../thread-data";
import { Blocked, NotSent, UnsentEdit } from "./not-sent";
import { Waiting } from "./on-its-way";
import type { MessageRow } from "./rows";

/** Puts a message in the composer to edit. */
export type EditOne = (message: Editable) => void;

/** What a screen reader hears after the message: when, or what became of it. */
export function fateOf({
	blocked,
	edited,
	notSent,
	onItsWay,
	receipt,
	time,
	unsentEdit,
}: MessageRow): string {
	if (blocked) {
		return COPY.blocked.spoken(blocked.reason);
	}
	if (notSent) {
		return COPY.notSent.spoken(notSent);
	}
	if (onItsWay) {
		return COPY.onItsWay[onItsWay];
	}
	return [
		time,
		...(edited ? [COPY.edited] : []),
		...(receipt ? [COPY.receipt[receipt]] : []),
		...(unsentEdit ? [COPY.unsentEdit.spoken(unsentEdit.reason)] : []),
	].join(", ");
}

/** Under the bubble: what became of it, and what they can do about that. */
export function Fate({
	onEdit,
	row,
	stillEditable,
}: {
	/** Absent while they can't send. */
	onEdit?: EditOne;
	row: MessageRow;
	/** Its 15 minutes aren't over. */
	stillEditable: boolean;
}) {
	const { actions } = useThreadScreen();
	const { blocked, edited, itemId, receipt, text, unsentEdit } = row;
	return (
		<>
			{edited || receipt ? (
				// The message above speaks both.
				<View
					accessibilityElementsHidden
					className="mx-1 mt-1 flex-row items-center gap-1.5"
					importantForAccessibility="no-hide-descendants"
				>
					{edited ? (
						<AppText
							className="text-[11px]"
							color="muted"
							testID="edited"
							variant="caption"
						>
							{COPY.edited}
						</AppText>
					) : null}
					{receipt ? <Ticks receipt={receipt} /> : null}
				</View>
			) : null}
			{unsentEdit && itemId ? (
				<UnsentEdit
					itemId={itemId}
					onEdit={
						onEdit && stillEditable
							? () =>
									onEdit({ itemId, text: unsentEdit.text, theyHaveIt: true })
							: undefined
					}
					reason={unsentEdit.reason}
					text={unsentEdit.text}
				/>
			) : null}
			{row.onItsWay === "waiting" && row.last ? <Waiting /> : null}
			{row.notSent ? (
				<NotSent
					again={row.again}
					id={row.id}
					pickUp={row.pickUp}
					reason={row.notSent}
					text={text}
				/>
			) : null}
			{blocked ? (
				<Blocked
					onDelete={() => actions.deleteMessage(blocked.itemId, false)}
					onEdit={onEdit && (() => onEdit({ itemId: blocked.itemId, text }))}
					pickUp={row.pickUp}
					reason={blocked.reason}
					text={text}
				/>
			) : null}
		</>
	);
}

// PROTOTYPE (#1191): write or edit one item in a native page sheet. Each field says what
// it's for and shows an example, so it's plain what to type. Throwaway.
import { useState } from "react";
import { Modal, ScrollView, TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import type { ProtoItem } from "./fixtures";
import { KindIcon } from "./parts";

function Input({
	label,
	hint,
	optional,
	value,
	placeholder,
	onChange,
	autoFocus,
}: {
	label: string;
	hint: string;
	optional?: boolean;
	value: string;
	placeholder: string;
	onChange: (v: string) => void;
	autoFocus?: boolean;
}) {
	const [fg, subtle] = [useTokenColor("foreground"), useTokenColor("subtle")];
	return (
		<View className="gap-1.5">
			<View className="flex-row items-baseline justify-between px-1">
				<AppText variant="footnote" weight="semibold">
					{label}
				</AppText>
				{optional ? (
					<AppText color="subtle" variant="caption">
						Optional
					</AppText>
				) : null}
			</View>
			<View className="rounded-row border border-border bg-surface px-3 py-2.5">
				<TextInput
					accessibilityLabel={label}
					autoFocus={autoFocus}
					multiline
					onChangeText={onChange}
					placeholder={placeholder}
					placeholderTextColor={subtle}
					style={{ color: fg, fontSize: 17, minHeight: 24 }}
					value={value}
				/>
			</View>
			<AppText className="px-1" color="muted" variant="caption">
				{hint}
			</AppText>
		</View>
	);
}

export function ItemSheet({
	item,
	isNew,
	onCancel,
	onSave,
}: {
	item: ProtoItem | null;
	isNew: boolean;
	onCancel: () => void;
	onSave: (i: ProtoItem) => void;
}) {
	return (
		<Modal
			animationType="slide"
			onRequestClose={onCancel}
			presentationStyle="pageSheet"
			visible={item !== null}
		>
			{/* Remount per item so the draft starts from it. */}
			{item ? (
				<SheetBody
					isNew={isNew}
					item={item}
					key={item.key}
					onCancel={onCancel}
					onSave={onSave}
				/>
			) : null}
		</Modal>
	);
}

function SheetBody({
	item,
	isNew,
	onCancel,
	onSave,
}: {
	item: ProtoItem;
	isNew: boolean;
	onCancel: () => void;
	onSave: (i: ProtoItem) => void;
}) {
	const [draft, setDraft] = useState(item);
	const own = item.kind === "plain";
	const ready = draft.name.trim() !== "" && draft.whenToUse.trim() !== "";
	return (
		<View className="flex-1 bg-background">
			<View className="flex-row items-center justify-between px-4 pt-4 pb-3">
				<PressScale onPress={onCancel}>
					<AppText color="accent" variant="body">
						Cancel
					</AppText>
				</PressScale>
				<AppText variant="body" weight="semibold">
					{isNew ? "Your own step" : "Edit item"}
				</AppText>
				<PressScale
					disabled={!ready}
					onPress={() => onSave({ ...draft, drafted: false })}
				>
					<AppText
						color={ready ? "accent" : "subtle"}
						variant="body"
						weight="semibold"
					>
						{isNew ? "Add" : "Save"}
					</AppText>
				</PressScale>
			</View>
			<ScrollView
				contentContainerClassName="gap-5 px-5 pt-2 pb-16"
				keyboardShouldPersistTaps="handled"
			>
				{own ? null : (
					<View className="flex-row items-center gap-3">
						<KindIcon item={item} />
						<AppText variant="headline">{item.name}</AppText>
					</View>
				)}
				{own ? (
					<Input
						autoFocus={isNew}
						hint="Short, like a to-do. Something you can do in the moment."
						label="What to do"
						onChange={(name) => setDraft({ ...draft, name })}
						placeholder="e.g. Walk round the block twice"
						value={draft.name}
					/>
				) : null}
				<Input
					hint="The moment it's for. Xolace offers it when that moment comes."
					label="When to use it"
					onChange={(whenToUse) => setDraft({ ...draft, whenToUse })}
					placeholder="e.g. When my chest goes tight before an exam"
					value={draft.whenToUse}
				/>
				<Input
					hint="What feels different after. Helps you notice it working."
					label="How you can tell it worked"
					onChange={(howToTell) => setDraft({ ...draft, howToTell })}
					optional
					placeholder="e.g. My shoulders drop by the time I'm back"
					value={draft.howToTell}
				/>
				{ready ? null : (
					<AppText className="px-1" color="subtle" variant="footnote">
						{own
							? "Fill in what to do and when to use it to add it."
							: "Say when to use it to save."}
					</AppText>
				)}
			</ScrollView>
		</View>
	);
}

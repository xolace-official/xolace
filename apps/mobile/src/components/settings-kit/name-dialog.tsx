import { Pressable, TextInput, View } from "react-native";
import {
	fieldBorder,
	SettingsDialog,
} from "@/components/settings-kit/settings-dialog";
import { visibleLength } from "@/components/settings-kit/settings-layout";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";

export interface NameDialogCopy {
	cancel: string;
	desc: string;
	field: string;
	reset?: string;
	save: string;
	title: string;
}

interface Props {
	autoCapitalize?: "none" | "words";
	canSave?: boolean;
	copy: NameDialogCopy;
	draft: string;
	error: string;
	max: number;
	onCancel: () => void;
	onDraft: (v: string) => void;
	onReset?: () => void;
	onSave: (trimmed: string) => void;
	open: boolean;
}

export function NameDialog({
	open,
	copy,
	max,
	draft,
	onDraft,
	error,
	canSave = true,
	onCancel,
	onSave,
	onReset,
	autoCapitalize = "none",
}: Props) {
	const bad = error !== "";
	const save = () => {
		if (canSave && !bad) {
			onSave(draft.trim());
		}
	};
	return (
		<SettingsDialog
			cancel={copy.cancel}
			desc={copy.desc}
			ok={copy.save}
			okDisabled={bad || !canSave}
			onCancel={onCancel}
			onOk={save}
			open={open}
			title={copy.title}
		>
			<AppText
				className="mt-4 text-[13px] text-foreground/62 leading-[17px]"
				variant="body"
				weight="semibold"
			>
				{copy.field}
			</AppText>
			<View
				className={cn(
					"mt-1.5 h-11.5 flex-row items-center rounded-[13px] border-[1.5px] border-continuous bg-surface-secondary px-3.5",
					fieldBorder(bad)
				)}
			>
				<TextInput
					accessibilityLabel={copy.field}
					autoCapitalize={autoCapitalize}
					autoCorrect={false}
					autoFocus
					className="flex-1 py-0 font-normal text-[17px] text-foreground"
					onChangeText={onDraft}
					onSubmitEditing={save}
					returnKeyType="done"
					selectionColorClassName="accent-accent"
					value={draft}
				/>
				<AppText
					className="text-[12.5px] text-foreground/42 leading-4"
					variant="body"
				>
					{`${visibleLength(draft)}/${max}`}
				</AppText>
			</View>
			{bad ? (
				<AppText
					accessibilityLiveRegion="polite"
					accessibilityRole="alert"
					className="mt-1.5 text-[13px] text-danger leading-[18px]"
					variant="body"
				>
					{error}
				</AppText>
			) : null}
			{onReset && copy.reset ? (
				<Pressable
					accessibilityRole="button"
					className="mt-2.5 self-start"
					onPress={onReset}
				>
					<AppText
						className="text-[14.5px] text-accent leading-5"
						variant="body"
						weight="medium"
					>
						{copy.reset}
					</AppText>
				</Pressable>
			) : null}
		</SettingsDialog>
	);
}

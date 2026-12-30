import { Button, Dialog, Spinner, useThemeColor } from "heroui-native";
import { View } from "react-native";
import { DialogBlurBackdrop } from "@/components/dialog-blur-backdrop";
import { AppText } from "@/components/shared/app-text";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { useClosesOnTap } from "@/lib/open-boxes";

interface Props {
	confirmLabel: string;
	description: string;
	isDestructive?: boolean;
	isLoading?: boolean;
	isOpen: boolean;
	onConfirm: () => void;
	onOpenChange: (open: boolean) => void;
	title: string;
}

export const ConfirmationDialog = ({
	isOpen,
	onOpenChange,
	title,
	description,
	confirmLabel,
	onConfirm,
	isDestructive = false,
	isLoading = false,
}: Props) => {
	const dangerFg = useThemeColor("danger-foreground") as string;
	useClosesOnTap(isOpen && !isLoading, () => onOpenChange(false));

	return (
		<Dialog isOpen={isOpen} onOpenChange={onOpenChange}>
			<Dialog.Portal>
				<DialogBlurBackdrop />
				<Dialog.Content className="mx-auto max-w-sm">
					<View className="mb-5 gap-1.5">
						<Dialog.Title>{title}</Dialog.Title>
						<Dialog.Description>
							<AppText className="text-foreground/60 text-sm">
								{description}
							</AppText>
						</Dialog.Description>
					</View>

					<View className="flex-row justify-end gap-3">
						<Button
							isDisabled={isLoading}
							onPress={() => {
								playSoftPress();
								onOpenChange(false);
							}}
							size="sm"
							variant="ghost"
						>
							Cancel
						</Button>
						<Button
							isDisabled={isLoading}
							onPress={() => {
								playAffirmativePress();
								onConfirm();
							}}
							size="sm"
							variant={isDestructive ? "danger" : "primary"}
						>
							{isLoading ? (
								<Spinner
									color={isDestructive ? dangerFg : undefined}
									size="sm"
								/>
							) : (
								confirmLabel
							)}
						</Button>
					</View>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog>
	);
};

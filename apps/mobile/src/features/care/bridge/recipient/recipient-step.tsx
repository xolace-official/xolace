import {
	BRIDGE_ADDRESS_TERM_MAX_CHARS,
	BRIDGE_NAME_MAX_CHARS,
} from "@xolace/backend/shared";
import { useRef } from "react";
import { type TextInputInstance, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { BackButton } from "@/components/shared/back-button";
import { CtaButton } from "@/components/shared/cta-button";
import type { IconName } from "@/components/shared/icon";
import { useBridgeScreen } from "@/features/care/bridge/bridge-data";
import {
	ADDRESS_TERMS,
	canWrite,
	RELATIONSHIPS,
	type Relationship,
} from "@/features/care/bridge/bridge-model";
import { QuotaHint } from "@/features/care/bridge/chrome/quota-hint";
import { COPY } from "@/features/care/bridge/copy";
import { Chips } from "@/features/care/bridge/recipient/chips";
import { Field } from "@/features/care/bridge/recipient/field";
import { playSoftPress } from "@/lib/haptics";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import {
	useKeyboardLift,
	useLiftStyle,
} from "@/lib/keyboard/use-keyboard-lift";

const CLOSE: IconName = { android: "close", ios: "xmark" };
// The bar under the form, and room to see the line being typed over it.
const BAR_ROOM = 110;
const FOCUS_DELAY_MS = 50;
const isRelationship = (s: string): s is Relationship =>
	(RELATIONSHIPS as readonly string[]).includes(s);

function Section({ title, sub }: { title: string; sub: string }) {
	return (
		<View className="gap-0.5 px-1">
			<AppText variant="subhead" weight="semibold">
				{title}
			</AppText>
			<AppText color="muted" variant="footnote">
				{sub}
			</AppText>
		</View>
	);
}

export function RecipientStep() {
	const { state, actions } = useBridgeScreen();
	const { name, relationship, addressTerm } = state.recipient;
	const addressRef = useRef<TextInputInstance | null>(null);
	const liftStyle = useLiftStyle(useKeyboardLift());

	// Picking a relationship (not un-picking it) moves on to the address field, which
	// mounts with the pick: hence the beat before focusing it.
	const pickRelationship = (next: Relationship) => {
		actions.selectRelationship(next);
		if (next !== relationship) {
			setTimeout(() => addressRef.current?.focus(), FOCUS_DELAY_MS);
		}
	};

	return (
		<View className="flex-1">
			<View className="px-4 pt-2">
				<BackButton
					haptic={playSoftPress}
					icon={CLOSE}
					label={COPY.recipient.close}
					onPress={actions.dismiss}
				/>
			</View>
			<KeyboardAwareScrollView
				bottomOffset={KEYBOARD_GAP + BAR_ROOM}
				className="flex-1"
				contentContainerClassName="gap-6 px-4 pt-4 pb-6"
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				showsVerticalScrollIndicator={false}
			>
				<View className="gap-2 px-1">
					<AppText accessibilityRole="header" variant="title">
						{COPY.recipient.title}
					</AppText>
					<AppText color="muted" variant="callout">
						{COPY.recipient.sub}
					</AppText>
				</View>
				<Field
					autoFocus
					label={COPY.recipient.nameLabel}
					max={BRIDGE_NAME_MAX_CHARS}
					onChange={actions.setName}
					placeholder={COPY.recipient.namePlaceholder}
					value={name}
				/>
				<View className="gap-3">
					<Section
						sub={COPY.recipient.relationshipSub}
						title={COPY.recipient.relationship}
					/>
					<Chips
						label={COPY.recipient.relationship}
						onPress={(r) => isRelationship(r) && pickRelationship(r)}
						options={RELATIONSHIPS}
						value={relationship}
					/>
				</View>
				{relationship ? (
					<View className="gap-3">
						<Section
							sub={COPY.recipient.addressSub}
							title={COPY.recipient.address}
						/>
						{ADDRESS_TERMS[relationship].length > 0 ? (
							<Chips
								label={COPY.recipient.address}
								onPress={(term) =>
									actions.setAddressTerm(addressTerm === term ? null : term)
								}
								options={ADDRESS_TERMS[relationship]}
								value={addressTerm}
							/>
						) : null}
						<Field
							label={COPY.recipient.address}
							max={BRIDGE_ADDRESS_TERM_MAX_CHARS}
							onChange={actions.setAddressTerm}
							placeholder={COPY.recipient.addressPlaceholder}
							ref={addressRef}
							value={addressTerm ?? ""}
						/>
					</View>
				) : null}
			</KeyboardAwareScrollView>
			<Animated.View style={liftStyle}>
				<View className="gap-1.5 bg-background px-4 pt-2 pb-safe-or-4">
					<CtaButton
						disabled={!canWrite(name)}
						haptic={playSoftPress}
						label={COPY.recipient.write}
						onPress={actions.write}
					/>
					<QuotaHint />
				</View>
			</Animated.View>
		</View>
	);
}

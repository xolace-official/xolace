import type { ReactNode } from "react";
import { View } from "react-native";
import { Footnote, SectionTitle } from "@/components/settings-kit/parts";

export function Section({
	title,
	note,
	children,
}: {
	title: string;
	note?: string;
	children: ReactNode;
}) {
	return (
		<View className="mt-7">
			<SectionTitle>{title}</SectionTitle>
			{children}
			{note ? <Footnote className="text-foreground/52">{note}</Footnote> : null}
		</View>
	);
}

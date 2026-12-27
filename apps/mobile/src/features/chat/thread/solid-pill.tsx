import type { ReactNode } from "react";
import { View } from "react-native";
import { cn } from "@/lib/cn";

/** The thread's floating pieces where there is no Liquid Glass: Android, and iOS before 26. */
export function SolidPill({
	children,
	className,
}: {
	children?: ReactNode;
	className?: string;
}) {
	return (
		<View
			className={cn(
				"rounded-[22px] border border-foreground/10 bg-surface shadow-card",
				className
			)}
			style={{ borderCurve: "continuous" }}
		>
			{children}
		</View>
	);
}

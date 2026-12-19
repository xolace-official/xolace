import { useToast } from "heroui-native";
import { useEffect } from "react";
import { toastChannel } from "@/components/shared/toast";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

export function ToastBridge() {
	const { toast: manager } = useToast();
	const reduced = useEffectiveReducedMotion();

	// Every render: `hide` reads the toasts of the render it came from.
	// biome-ignore lint/plugin/no-unreasoned-effect: hands the module toast channel this render's toast manager and motion setting.
	useEffect(() => {
		toastChannel.attach({ manager, reduced });
	});

	// biome-ignore lint/plugin/no-unreasoned-effect: detaches the module toast channel on unmount.
	useEffect(() => () => toastChannel.detach(), []);

	return null;
}

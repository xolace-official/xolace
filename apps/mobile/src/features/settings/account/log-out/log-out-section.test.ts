/** The Log out row as it is drawn, with and without a connection. */
import { createElement, type ReactNode } from "react";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import type { Account } from "../account-data";

interface Drawn {
	accessibilityLabel?: string;
	accessibilityRole?: string;
	accessibilityState?: { disabled?: boolean };
	children?: ReactNode;
	className?: string;
	onPress?: () => void;
}
const screen = vi.hoisted(() => ({
	drawn: [] as Drawn[],
	draws: (props: Drawn) => {
		screen.drawn.push(props);
		return props.children;
	},
	nothing: () => null,
}));
vi.mock("react-native", () => ({
	Platform: { OS: "ios" },
	View: screen.draws,
}));
vi.mock("@/components/settings-kit/tint-press", () => ({
	TintPress: screen.draws,
}));
vi.mock("@/components/shared/app-text", () => ({ AppText: screen.draws }));
vi.mock("@/components/settings-kit/parts", () => ({
	Footnote: screen.nothing,
	Hairline: screen.nothing,
	SettingsCard: ({ children }: Drawn) => children,
}));
vi.mock("@/components/shared/icon", () => ({ Icon: screen.nothing }));
vi.mock("@/components/shared/confirmation-dialog", () => ({
	ConfirmationDialog: screen.nothing,
}));
vi.mock("@/design/scheme", () => ({ useScheme: () => "light" }));
vi.mock("@/lib/use-token-color", () => ({ useTokenColor: () => "" }));
vi.mock("@/lib/haptics", () => ({ playSoftPress: vi.fn() }));
vi.mock("@/features/settings/account/use-account", () => ({
	useAccount: vi.fn(),
}));

async function row(logOutNeeds: string | undefined) {
	const { AccountProvider } = await import("../account-data");
	const { LogOutSection } = await import("./log-out-section");
	const askLogOut = vi.fn();
	screen.drawn = [];
	const value = {
		actions: { askLogOut },
		state: { logOutNeeds, logOutOpen: false, onlyHere: {} },
	} as unknown as Account;
	const tree = renderTree(
		createElement(AccountProvider, {
			// biome-ignore lint/correctness/noChildrenProp: the provider's type asks for them.
			children: createElement(LogOutSection),
			value,
		})
	);
	onTestFinished(tree.unmount);
	const drawn = screen.drawn.find(({ accessibilityLabel }) =>
		accessibilityLabel?.startsWith("Log out")
	);
	const label = screen.drawn.find(({ children }) => children === "Log out");
	return { askLogOut, drawn, label };
}

beforeAll(() => {
	vi.resetModules();
});

it("greys Log out without a connection, says why, and takes no tap", async () => {
	const { drawn, label } = await row("Needs a connection");
	expect(drawn).toMatchObject({
		accessibilityRole: "button",
		accessibilityState: { disabled: true },
	});
	expect(drawn?.accessibilityLabel).toContain("Needs a connection");
	expect(drawn?.onPress).toBeUndefined();
	expect(label?.className).toContain("opacity");
});

it("asks before it logs out, with one", async () => {
	const { askLogOut, drawn, label } = await row(undefined);
	drawn?.onPress?.();
	expect(askLogOut).toHaveBeenCalledOnce();
	expect(label?.className).not.toContain("opacity");
});

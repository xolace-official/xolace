import { createContext, type ReactNode, use } from "react";
import type { OnlyHere } from "@/features/settings/account/account-model";
import type { NameKind, SignIn } from "@/features/settings/account/copy";
import { useAccount } from "@/features/settings/account/use-account";

export interface NameDraft {
	draft: string;
	error: string;
	kind: NameKind;
}

export interface Account {
	actions: {
		edit: (kind: NameKind) => void;
		setDraft: (draft: string) => void;
		cancelEdit: () => void;
		save: (trimmed: string) => void;
		resetSpace: () => void;
		manageSubscription: () => void;
		restore: () => void;
		askLogOut: () => void;
		closeLogOut: () => void;
		logOut: () => void;
		openPrivacy: () => void;
	};
	state: {
		signIn: SignIn | undefined;
		name: string | undefined;
		onlyHere: OnlyHere;
		space: string | null | undefined;
		companion: string;
		plus: boolean | undefined;
		restoring: boolean;
		dialog: NameDraft | null;
		/** Why they can't log out now, if they can't. */
		logOutNeeds: string | undefined;
		logOutOpen: boolean;
	};
}

const AccountContext = createContext<Account | null>(null);

export function AccountProvider({
	value,
	children,
}: {
	value: Account;
	children: ReactNode;
}) {
	return <AccountContext value={value}>{children}</AccountContext>;
}

export function AccountData({
	onlyHere,
	children,
}: {
	/** Chat's, composed by the route. */
	onlyHere: OnlyHere;
	children: ReactNode;
}) {
	return (
		<AccountProvider value={useAccount(onlyHere)}>{children}</AccountProvider>
	);
}

export function useAccountScreen(): Account {
	const value = use(AccountContext);
	if (!value) {
		throw new Error("useAccountScreen needs an AccountProvider above it");
	}
	return value;
}

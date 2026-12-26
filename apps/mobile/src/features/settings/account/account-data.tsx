import { createContext, type ReactNode, use } from "react";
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
		space: string | null | undefined;
		companion: string;
		plus: boolean | undefined;
		restoring: boolean;
		dialog: NameDraft | null;
		logOutOpen: boolean;
		/** Chat messages that haven't sent, which a sign-out deletes. */
		unsent: number;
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
	unsent,
	children,
}: {
	/** Chat's, composed by the route. */
	unsent: number;
	children: ReactNode;
}) {
	return (
		<AccountProvider value={useAccount(unsent)}>{children}</AccountProvider>
	);
}

export function useAccountScreen(): Account {
	const value = use(AccountContext);
	if (!value) {
		throw new Error("useAccountScreen needs an AccountProvider above it");
	}
	return value;
}

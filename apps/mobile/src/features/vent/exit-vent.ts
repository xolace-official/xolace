const HOME = "/today";

interface Navigator {
	back: () => void;
	canGoBack: () => boolean;
	dismissTo: (href: typeof HOME) => void;
}

export function exitVent(router: Navigator): void {
	if (router.canGoBack()) {
		router.back();
		return;
	}
	router.dismissTo(HOME);
}

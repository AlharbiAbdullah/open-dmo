/**
 * The typed message catalog contract. `en.ts` and `ar.ts` each implement this
 * interface with `satisfies Messages`, so a missing or extra key in either
 * catalog is a compile error caught by the repo-wide `tsgo --noEmit` gate.
 *
 * Values are plain strings, or functions when interpolation is needed.
 * Latin tokens (task ids, control ids) interpolated into Arabic prose must be
 * wrapped in <Bdi> at the render site, never inside catalog strings.
 */
export interface Messages {
	appName: string;
	tagline: string;

	nav: {
		home: string;
		chat: string;
		board: string;
		deliverables: string;
		activity: string;
		office: string;
		settings: string;
	};

	panel: {
		myWork: string;
	};

	common: {
		close: string;
		language: string;
		languageNameEn: string;
		languageNameAr: string;
		theme: string;
		themeLight: string;
		themeDark: string;
		themeSystem: string;
		loadFailed: string;
		retry: string;
		loading: string;
		comingSoon: string;
	};

	agentStatus: {
		working: string;
		needsYou: string;
		idle: string;
	};

	join: {
		title: string;
		body: string;
		commandHint: string;
		copyCommand: string;
		copied: string;
		errorTitle: string;
		retry: string;
	};

	chat: {
		composerPlaceholder: string;
		send: string;
		stop: string;
		you: string;
		working: string;
		jumpToLatest: string;
		newConversation: string;
		sessionsTitle: string;
		queuedSteer: string;
		copy: string;
		copied: string;
		starter1: string;
		starter2: string;
		starter3: string;
		connecting: string;
		reconnecting: string;
		sessionExited: string;
		startFailed: string;
		promptNotSent: string;
		emptyTitle: string;
		emptyBody: string;
	};

	board: {
		empty: string;
		backlogOwner: string;
		due: (p: { date: string }) => string;
		broken: string;
		upstreamNote: string;
		loadFailed: string;
	};

	task: {
		owner: string;
		department: string;
		capability: string;
		created: string;
		state: string;
		actions: string;
		handoff: string;
		handoffTitle: string;
		handoffEmployee: string;
		handoffDepartment: string;
		handoffCapability: string;
		handoffSubmit: string;
		cancel: string;
		history: string;
		historyEmpty: string;
		notFound: string;
		actionDone: (p: { result: string }) => string;
	};

	home: {
		needsYou: string;
		needsYouEmpty: string;
		myTasks: string;
		myTasksEmpty: string;
		openBoard: string;
		askAgent: string;
	};

	jump: {
		placeholder: string;
	};

	mode: {
		ask: string;
		policyCeiling: string;
		act: string;
		askHint: string;
		actHint: string;
	};

	deliverables: {
		empty: string;
		notDrafted: string;
		version: (p: { n: number }) => string;
		statusDraft: string;
		statusReviewed: string;
		statusSigned: string;
		statusRejected: string;
		signedLine: (p: { by: string; date: string }) => string;
		authoredBy: (p: { by: string }) => string;
		versions: string;
		showDiff: string;
		hideDiff: string;
		citations: string;
		sign: string;
		signTitle: (p: { id: string }) => string;
		signBody: string;
		signConfirm: string;
		attestDocument: string;
		attestSigner: string;
		attestDate: string;
		requestChanges: string;
		requestChangesTitle: string;
		requestChangesPlaceholder: string;
		requestChangesSend: string;
		openReviews: (p: { n: number }) => string;
	};

	activity: {
		empty: string;
		filterAll: string;
		filterMine: string;
		filterDeliverables: string;
	};

	office: {
		manager: string;
		members: (p: { n: number }) => string;
		assets: (p: { n: number }) => string;
		roster: string;
		agents: string;
		assetsTitle: string;
		authorityMember: string;
		authorityLead: string;
		authorityManager: string;
	};

	settings: {
		language: string;
		theme: string;
		notifications: string;
		notificationsEnable: string;
		notificationsGranted: string;
		notificationsDenied: string;
		notificationsInsecure: string;
		myAgents: string;
		advanced: string;
		connection: string;
		insecureHttp: string;
	};

	dialogs: {
		approval: string;
		expiresIn: (p: { time: string }) => string;
		agentWants: (p: { action: string }) => string;
		allow: string;
		deny: string;
		destructiveAllow: string;
		destructiveNote: string;
		tierLine: (p: { tier: string }) => string;
		wontAskAgain: string;
		details: string;
		allowed: string;
		denied: string;
		expired: string;
		inputSubmit: string;
		agentNeedsYou: string;
		evidenceTruncated: string;
		beforeUnavailable: string;
		openChat: string;
		leaveGuard: string;
	};

	placeholder: {
		title: (p: { screen: string }) => string;
		body: string;
	};
}

export type Locale = "ar" | "en";

export const LOCALES: readonly Locale[] = ["ar", "en"];

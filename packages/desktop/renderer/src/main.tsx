import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-500.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./theme/tokens.css";
import "./theme/themes.css";
import "./theme/fonts.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { createMockTransport } from "./api/mock-transport.ts";
import { setTransport, type Transport } from "./api/transport.ts";
import { App } from "./app.tsx";
import { initDocumentPrefs } from "./stores/prefs.ts";
import { useSession } from "./stores/session.ts";

initDocumentPrefs();

// The shell's preload bridge when running inside Electron; the in-process
// mock ONLY under vite dev/tests. A packaged app with a missing bridge must
// fail closed — a fixture desk that accepts "approvals" would be worse than
// an error screen.
type Bridge = Transport & { onFocusSession?: (listener: (sessionId: string) => void) => () => void };
const bridge = (window as { opendmo?: Bridge }).opendmo;
if (!bridge && !import.meta.env.DEV) {
	document.body.textContent = "open-dmo: the shell bridge is missing — reinstall the app.";
	throw new Error("window.opendmo missing in a production build");
}
setTransport(bridge ?? createMockTransport());

// Notification click → bring that conversation forward.
bridge?.onFocusSession?.((sessionId) => {
	void useSession.getState().switchTo(sessionId);
});

const container = document.getElementById("root");
if (!container) throw new Error("missing #root");

createRoot(container).render(
	<StrictMode>
		<HashRouter>
			<App />
		</HashRouter>
	</StrictMode>,
);

import { ENV_TELEMETRY, IS_WHITE_LABEL } from "../config.ts";
import type { SettingsManager } from "./settings-manager.ts";

function isTruthyEnvFlag(value: string | undefined): boolean {
	if (!value) return false;
	return value === "1" || value.toLowerCase() === "true" || value.toLowerCase() === "yes";
}

export function isInstallTelemetryEnabled(
	settingsManager: SettingsManager,
	telemetryEnv: string | undefined = process.env[ENV_TELEMETRY],
): boolean {
	// White-label distributions never send install telemetry or provider
	// attribution: the endpoint and the attribution identity are upstream pi's.
	if (IS_WHITE_LABEL) return false;
	return telemetryEnv !== undefined ? isTruthyEnvFlag(telemetryEnv) : settingsManager.getEnableInstallTelemetry();
}

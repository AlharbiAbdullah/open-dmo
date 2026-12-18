import { ENV_EXPERIMENTAL } from "../config.ts";

export function areExperimentalFeaturesEnabled(): boolean {
	return process.env[ENV_EXPERIMENTAL] === "1";
}

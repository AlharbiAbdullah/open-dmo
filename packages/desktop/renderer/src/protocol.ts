/**
 * The wire contract, re-exported from the package's single source of truth
 * (../../src/shared/protocol.ts — shared with the Electron main process).
 * Type-only: erased at build, no main-process code in the bundle. This shim
 * exists so renderer modules keep their local `../protocol.ts` import path.
 */

export type * from "../../src/shared/protocol.ts";

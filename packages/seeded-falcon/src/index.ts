import { createFalconApi } from "./api"
import { wasmBackend } from "./wasmBackend"

export type { FalconBackend } from "./api"
export * from "./profiles"

export const { isFalconAvailable, getFalconPublicKey, signFalconDigest, verifyFalconDigest } =
  createFalconApi(wasmBackend)

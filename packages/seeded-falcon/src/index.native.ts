import { createFalconApi } from "./api"
import { nativeBackend } from "./nativeBackend"

export type { FalconBackend } from "./api"
export * from "./profiles"

export const { isFalconAvailable, getFalconPublicKey, signFalconDigest, verifyFalconDigest } =
  createFalconApi(nativeBackend)

import type { FalconBackend } from "./api"

const unavailable = (): never => {
  throw new Error("Falcon accounts are not available on this platform yet")
}

export const nativeBackend: FalconBackend = {
  isAvailable: () => false,
  publicKey: unavailable,
  signDigest: unavailable,
  verifyDigest: unavailable,
}

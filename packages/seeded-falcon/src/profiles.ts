export const FALCON512_ROTATING_PROFILE = 6
export const FALCON512_FIXED_PROFILE = 7
export const FALCON1024_ROTATING_PROFILE = 8
export const FALCON1024_FIXED_PROFILE = 9

export type FalconProfile =
  | typeof FALCON512_ROTATING_PROFILE
  | typeof FALCON512_FIXED_PROFILE
  | typeof FALCON1024_ROTATING_PROFILE
  | typeof FALCON1024_FIXED_PROFILE

export const FALCON_SEED_LENGTH = 32
export const FALCON_DIGEST_LENGTH = 64
export const FALCON_RANDOMNESS_LENGTH = 32

const FALCON512_LENGTHS = { publicKey: 897, signature: 666 } as const
const FALCON1024_LENGTHS = { publicKey: 1793, signature: 1280 } as const

const LENGTHS = new Map<unknown, typeof FALCON512_LENGTHS | typeof FALCON1024_LENGTHS>([
  [FALCON512_ROTATING_PROFILE, FALCON512_LENGTHS],
  [FALCON512_FIXED_PROFILE, FALCON512_LENGTHS],
  [FALCON1024_ROTATING_PROFILE, FALCON1024_LENGTHS],
  [FALCON1024_FIXED_PROFILE, FALCON1024_LENGTHS],
])

export const getFalconLengths = (profile: FalconProfile) => {
  const lengths = LENGTHS.get(profile)
  if (!lengths) throw new Error(`Unsupported Falcon profile ${profile}`)
  return lengths
}

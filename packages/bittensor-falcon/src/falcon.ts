import { FALCON_WASM_BASE64 } from "./wasm.gen"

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

const LENGTHS: Record<number, typeof FALCON512_LENGTHS | typeof FALCON1024_LENGTHS> = {
  [FALCON512_ROTATING_PROFILE]: FALCON512_LENGTHS,
  [FALCON512_FIXED_PROFILE]: FALCON512_LENGTHS,
  [FALCON1024_ROTATING_PROFILE]: FALCON1024_LENGTHS,
  [FALCON1024_FIXED_PROFILE]: FALCON1024_LENGTHS,
}

export const getFalconLengths = (profile: FalconProfile) => {
  const lengths = Object.hasOwn(LENGTHS, profile) ? LENGTHS[profile] : undefined
  if (!lengths) throw new Error(`Unsupported Falcon profile ${profile}`)
  return lengths
}

type WebAssemblyApi = {
  Module: new (bytes: Uint8Array) => object
  Instance: new (module: object) => { exports: unknown }
}

type FalconExports = {
  memory: { buffer: ArrayBuffer }
  falcon_alloc: (length: number) => number
  falcon_free: (pointer: number, length: number) => void
  falcon_public_key: (profile: number, seed: number, out: number) => number
  falcon_sign_digest: (
    profile: number,
    seed: number,
    digest: number,
    randomness: number,
    out: number
  ) => number
  falcon_verify_digest: (
    profile: number,
    publicKey: number,
    digest: number,
    signature: number
  ) => number
}

let falconModule: object | undefined

const getModule = () => {
  const { WebAssembly } = globalThis as { WebAssembly?: WebAssemblyApi }
  if (!WebAssembly)
    throw new Error("Falcon accounts need WebAssembly, which this environment does not provide")
  falconModule ??= new WebAssembly.Module(
    Uint8Array.from(atob(FALCON_WASM_BASE64), (char) => char.charCodeAt(0))
  )
  return { WebAssembly, module: falconModule }
}

const withWipedInstance = <T>(run: (wasm: FalconExports) => T): T => {
  const { WebAssembly, module } = getModule()
  const wasm = new WebAssembly.Instance(module).exports as FalconExports
  try {
    return run(wasm)
  } finally {
    new Uint8Array(wasm.memory.buffer).fill(0)
  }
}

const SIGN_ERRORS: Record<number, string> = {
  1: "Unsupported Falcon profile",
  2: "Invalid derived Falcon private key",
  3: "Falcon signature self-check failed",
}

const assertLength = (name: string, bytes: Uint8Array, length: number) => {
  if (bytes.length !== length) throw new Error(`A Falcon ${name} is ${length} bytes`)
}

const withBuffers = <T>(
  inputs: Uint8Array[],
  outputLength: number,
  run: (wasm: FalconExports, inputPointers: number[], outputPointer: number) => T
): T =>
  withWipedInstance((wasm) => {
    const inputPointers = inputs.map((input) => wasm.falcon_alloc(input.length))
    const outputPointer = wasm.falcon_alloc(outputLength)
    inputs.forEach((input, i) => {
      new Uint8Array(wasm.memory.buffer).set(input, inputPointers[i])
    })
    return run(wasm, inputPointers, outputPointer)
  })

const readOutput = (wasm: FalconExports, pointer: number, length: number) =>
  new Uint8Array(wasm.memory.buffer).slice(pointer, pointer + length)

export const getFalconPublicKey = (profile: FalconProfile, seed: Uint8Array) => {
  const { publicKey } = getFalconLengths(profile)
  assertLength("seed", seed, FALCON_SEED_LENGTH)
  return withBuffers([seed], publicKey, (wasm, [seedPointer], out) => {
    const code = wasm.falcon_public_key(profile, seedPointer as number, out)
    if (code !== 0) throw new Error(SIGN_ERRORS[code] ?? `Falcon key generation failed (${code})`)
    return readOutput(wasm, out, publicKey)
  })
}

export const signFalconDigest = (
  profile: FalconProfile,
  seed: Uint8Array,
  digest: Uint8Array,
  randomness: Uint8Array
) => {
  const { signature } = getFalconLengths(profile)
  assertLength("seed", seed, FALCON_SEED_LENGTH)
  assertLength("digest", digest, FALCON_DIGEST_LENGTH)
  assertLength("signing randomness", randomness, FALCON_RANDOMNESS_LENGTH)
  return withBuffers(
    [seed, digest, randomness],
    signature,
    (wasm, [seedPointer, digestPointer, randomnessPointer], out) => {
      const code = wasm.falcon_sign_digest(
        profile,
        seedPointer as number,
        digestPointer as number,
        randomnessPointer as number,
        out
      )
      if (code !== 0) throw new Error(SIGN_ERRORS[code] ?? `Falcon signing failed (${code})`)
      return readOutput(wasm, out, signature)
    }
  )
}

export const verifyFalconDigest = (
  profile: FalconProfile,
  publicKey: Uint8Array,
  digest: Uint8Array,
  signature: Uint8Array
) => {
  const lengths = getFalconLengths(profile)
  if (
    publicKey.length !== lengths.publicKey ||
    digest.length !== FALCON_DIGEST_LENGTH ||
    signature.length !== lengths.signature
  )
    return false
  return withBuffers(
    [publicKey, digest, signature],
    0,
    (wasm, [publicKeyPointer, digestPointer, signaturePointer]) =>
      wasm.falcon_verify_digest(
        profile,
        publicKeyPointer as number,
        digestPointer as number,
        signaturePointer as number
      ) === 1
  )
}

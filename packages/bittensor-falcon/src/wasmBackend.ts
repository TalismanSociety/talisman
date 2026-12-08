import type { FalconBackend } from "./api"
import { type FalconProfile, getFalconLengths } from "./profiles"
import { FALCON_WASM_BASE64 } from "./wasm.gen"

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

const getWebAssembly = () => (globalThis as { WebAssembly?: WebAssemblyApi }).WebAssembly

let falconModule: object | undefined

const getModule = () => {
  const WebAssembly = getWebAssembly()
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

const ERRORS: Record<number, string> = {
  1: "Unsupported Falcon profile",
  2: "Invalid derived Falcon private key",
  3: "Falcon signature self-check failed",
}

const check = (code: number, operation: string) => {
  if (code !== 0) throw new Error(ERRORS[code] ?? `Falcon ${operation} failed (${code})`)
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

export const wasmBackend: FalconBackend = {
  isAvailable: () => getWebAssembly() !== undefined,

  publicKey: (profile: FalconProfile, seed) => {
    const { publicKey } = getFalconLengths(profile)
    return withBuffers([seed], publicKey, (wasm, [seedPointer], out) => {
      check(wasm.falcon_public_key(profile, seedPointer as number, out), "key generation")
      return readOutput(wasm, out, publicKey)
    })
  },

  signDigest: (profile, seed, digest, randomness) => {
    const { signature } = getFalconLengths(profile)
    return withBuffers(
      [seed, digest, randomness],
      signature,
      (wasm, [seedPointer, digestPointer, randomnessPointer], out) => {
        check(
          wasm.falcon_sign_digest(
            profile,
            seedPointer as number,
            digestPointer as number,
            randomnessPointer as number,
            out
          ),
          "signing"
        )
        return readOutput(wasm, out, signature)
      }
    )
  },

  verifyDigest: (profile, publicKey, digest, signature) =>
    withBuffers(
      [publicKey, digest, signature],
      0,
      (wasm, [publicKeyPointer, digestPointer, signaturePointer]) =>
        wasm.falcon_verify_digest(
          profile,
          publicKeyPointer as number,
          digestPointer as number,
          signaturePointer as number
        ) === 1
    ),
}

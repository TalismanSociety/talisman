import {
  addressFromPublicKey,
  decodeReceivingAddress,
  hex,
  isReceivingAddress,
  type ReceivingAddress,
} from "@talismn/crypto"

export type ReceivingRecipient = {
  receivingAddress: string
  address: string
  kind: ReceivingAddress["kind"]
  descriptor: Uint8Array
}

export const parseReceivingAddress = (
  value: string | null | undefined
): ReceivingRecipient | null => {
  if (!value || !isReceivingAddress(value)) return null
  try {
    const { kind, descriptor, accountId } = decodeReceivingAddress(value)
    return {
      receivingAddress: value,
      address: addressFromPublicKey(accountId, "ss58"),
      kind,
      descriptor,
    }
  } catch {
    return null
  }
}

const HASHED_SCHEMES: Record<number, string> = { 1: "Sr25519", 3: "Ed25519" }

export const getRegistrationDescriptor = ({ kind, descriptor }: ReceivingRecipient) => {
  const initial_commitment = `0x${hex.encode(descriptor.subarray(2))}`
  return kind === "hashed"
    ? {
        type: "Classical",
        value: {
          version: descriptor[0],
          scheme: { type: HASHED_SCHEMES[descriptor[1] ?? 0] },
          initial_commitment,
        },
      }
    : {
        type: "MlDsa65",
        value: { version: descriptor[0], algorithm: descriptor[1], initial_commitment },
      }
}

export const isSameDescriptor = (
  stored: {
    version?: number
    algorithm?: number
    scheme?: { type?: string }
    initial_commitment?: string
  },
  recipient: ReceivingRecipient
) => {
  const { value } = getRegistrationDescriptor(recipient)
  return (
    stored.version === value.version &&
    stored.initial_commitment?.toLowerCase() === value.initial_commitment &&
    ("algorithm" in value
      ? stored.algorithm === value.algorithm
      : stored.scheme?.type === value.scheme.type)
  )
}

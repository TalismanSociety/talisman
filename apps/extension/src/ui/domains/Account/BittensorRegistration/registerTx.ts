import { BITTENSOR_PQ_SCHEMES, getBittensorPqCurveByProfile, hex } from "@talismn/crypto"
import type { ScaleApi } from "@talismn/sapi"

export const getRegistrationDeposit = async (sapi: ScaleApi) =>
  (await sapi.getStorage<bigint | null>(
    "HashedAccounts",
    "HashedAccountRegistrationDeposit",
    []
  )) ?? sapi.getConstant<bigint>("HashedAccounts", "RegistrationDeposit")

export const isHashedAccountsEnabled = async (sapi: ScaleApi) =>
  !!(await sapi.getStorage<boolean | null>("AdminUtils", "HashedAccountsEnabled", []))

export const getRegisterPayload = ({
  sapi,
  payer,
  descriptor,
  deposit,
}: {
  sapi: ScaleApi
  payer: string
  descriptor: `0x${string}`
  deposit: bigint
}) => {
  return sapi.getExtrinsicPayload(
    "Utility",
    "batch_all",
    {
      calls: [
        sapi.getDecodedCall("HashedAccounts", "check_registration_deposit", {
          max_deposit: deposit,
        }),
        sapi.getDecodedCall("HashedAccounts", "register", {
          descriptor: getBittensorPqRegistrationDescriptor(hex.decode(descriptor.slice(2))),
        }),
      ],
    },
    { address: payer }
  )
}

export const getBittensorPqRegistrationDescriptor = (descriptor: Uint8Array) => {
  const curve = getBittensorPqCurveByProfile(descriptor[1] ?? 0)
  if (!curve) throw new Error("Not a quantum-resistant account descriptor")
  return {
    type: BITTENSOR_PQ_SCHEMES[curve.scheme].runtime.registrationVariant,
    value: {
      version: descriptor[0],
      algorithm: descriptor[1],
      initial_commitment: `0x${hex.encode(descriptor.subarray(2))}`,
    },
  }
}

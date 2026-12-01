import type { KeypairCurve } from "@talismn/crypto"
import { Err, Ok, type Result } from "ts-results"

import type { Address } from "../../types/base"
import { passwordStore } from "../app/store.password"
import { keyringStore } from "./store"

const KEYRING_PASSWORD_MISMATCH_MESSAGE =
  "Talisman couldn't unlock this account for signing. Lock Talisman to try another password or see your recovery options."

export const withSecretKey = async <T>(
  address: Address,
  cb: (secretKey: Uint8Array, curve: KeypairCurve) => T | Promise<T>
): Promise<Result<T, "Unauthorised" | "Account not found" | "Private key unavailable" | Error>> => {
  let secretKey: Uint8Array | null = null
  let curve: KeypairCurve
  let password: string | undefined

  try {
    try {
      const account = await keyringStore.getAccount(address)

      if (!account) return Err("Account not found")
      if (account.type !== "keypair") return Err("Private key unavailable")

      password = await passwordStore.getPassword()
      if (!password) return Err("Unauthorised")

      secretKey = await keyringStore.getAccountSecretKey(address, password)
      curve = account.curve
    } catch (error) {
      // the user chose to open the wallet with a password that doesn't open the keyring
      if (password && (await keyringStore.checkPassword(password)) === "mismatched")
        return Err(new Error(KEYRING_PASSWORD_MISMATCH_MESSAGE))

      await passwordStore.clearPassword("error")
      throw error
    }
    return Ok(await cb(secretKey, curve))
  } catch (error) {
    return new Err(error as Error)
  } finally {
    // cleanup
    secretKey?.fill(0)
  }
}

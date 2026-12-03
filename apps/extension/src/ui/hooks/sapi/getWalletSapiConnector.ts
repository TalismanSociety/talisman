import { isAccountBittensorMlDsa } from "@core/domains/keyring/exports"
import { MLDSA_FIXED_PROFILE, normalizeAddress } from "@talismn/crypto"
import type { SapiConnectorProps } from "@talismn/sapi"
import { api } from "@ui/api"
import { accountsMap$ } from "@ui/state/accounts"
import { firstValueFrom } from "rxjs"

export const getWalletSapiConnector = (chainId: string): SapiConnectorProps => ({
  chainId,
  send: (...args) => api.subSend(chainId, ...args),
  submit: api.subSubmit,
  submitWithBittensorMevShield: api.subSubmitWithBittensorMevShield,
  getMlDsaProfile: async (address) => {
    const accounts = await firstValueFrom(accountsMap$)
    return isAccountBittensorMlDsa(accounts[normalizeAddress(address)]) ? MLDSA_FIXED_PROFILE : null
  },
})

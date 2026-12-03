import type { SapiConnectorProps } from "../types"

export type SapiConnector = Required<SapiConnectorProps>

export const getSapiConnector = ({
  chainId,
  send,
  submit,
  submitWithBittensorMevShield,
  getMlDsaProfile,
}: SapiConnectorProps): SapiConnector => ({
  chainId,
  send,
  getMlDsaProfile: async (address) => (getMlDsaProfile ? getMlDsaProfile(address) : null),
  submit: (...args) => {
    if (submit) return submit(...args)
    throw new Error("submit handler not provided")
  },
  submitWithBittensorMevShield: (...args) => {
    if (submitWithBittensorMevShield) return submitWithBittensorMevShield(...args)
    throw new Error("submitWithBittensorMevShield handler not provided")
  },
})

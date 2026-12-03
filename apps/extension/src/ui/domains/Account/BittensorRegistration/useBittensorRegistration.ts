import { type Account, isAccountBittensorMlDsaRotating } from "@core/domains/keyring/exports"
import type { HexString } from "@talismn/util"
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { sortBittensorNetworkIds, useBittensorNetworkIds } from "@ui/state/bittensor"
import { useMemo } from "react"

import { getMlDsaRegistrationStorageKey } from "./registrationStorageKey"

export type BittensorRegistration = "not-needed" | "registered" | "unregistered" | "unknown"

const isRegisteredQueryOptions = (networkId: string | null | undefined, address: string | null) =>
  queryOptions({
    queryKey: ["isRegisteredOnBittensor", networkId, address],
    queryFn: async () => {
      if (!networkId || !address) return null
      const finalizedHead = await api.subSend<HexString>(networkId, "chain_getFinalizedHead", [])
      const registration = await api.subSend<HexString | null>(networkId, "state_getStorage", [
        getMlDsaRegistrationStorageKey(address),
        finalizedHead,
      ])
      return !!registration
    },
    enabled: !!networkId && !!address,
    refetchInterval: (query) => (query.state.data ? false : 6_000),
  })

const toRegistration = (isRotating: boolean, isRegistered: boolean | null | undefined) => {
  if (!isRotating) return "not-needed"
  if (typeof isRegistered !== "boolean") return "unknown"
  return isRegistered ? "registered" : "unregistered"
}

export const useBittensorRegistration = (
  account: Account | null | undefined,
  networkId: string | null | undefined
): BittensorRegistration => {
  const isRotating = isAccountBittensorMlDsaRotating(account)
  const { data } = useQuery(
    isRegisteredQueryOptions(networkId, isRotating ? account.address : null)
  )
  return toRegistration(isRotating, data)
}

export const useUnregisteredRotatingAddresses = (accounts: Account[]) => {
  const bittensorNetworkIds = useBittensorNetworkIds()
  const rotatingAddresses = useMemo(
    () => accounts.filter(isAccountBittensorMlDsaRotating).map((account) => account.address),
    [accounts]
  )
  const results = useQueries({
    queries: rotatingAddresses.flatMap((address) =>
      bittensorNetworkIds.map((networkId) => isRegisteredQueryOptions(networkId, address))
    ),
  })

  return useMemo(
    () =>
      new Set(
        rotatingAddresses.filter(
          (_, i) =>
            !results
              .slice(i * bittensorNetworkIds.length, (i + 1) * bittensorNetworkIds.length)
              .some((result) => result.data === true)
        )
      ),
    [rotatingAddresses, results, bittensorNetworkIds.length]
  )
}

export const useBittensorRegistrations = (account: Account | null | undefined) => {
  const isRotating = isAccountBittensorMlDsaRotating(account)
  const bittensorNetworkIds = useBittensorNetworkIds()
  const networkIds = useMemo(
    () => sortBittensorNetworkIds(bittensorNetworkIds),
    [bittensorNetworkIds]
  )
  const results = useQueries({
    queries: networkIds.map((networkId) =>
      isRegisteredQueryOptions(networkId, isRotating ? account.address : null)
    ),
  })

  return useMemo(
    () =>
      networkIds.map((networkId, i) => ({
        networkId,
        registration: toRegistration(isRotating, results[i]?.data),
      })),
    [networkIds, results, isRotating]
  )
}

import { BITTENSOR_NETWORK_IDS } from "@core/domains/bittensor/exports"
import { type Account, isAccountBittensorPqRotating } from "@core/domains/keyring/exports"
import type { HexString } from "@talismn/util"
import { queryOptions, type UseQueryResult, useQueries, useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { useBittensorNetworkIds } from "@ui/state/bittensor"
import { useMemo } from "react"

import { getBittensorPqRegistrationStorageKey } from "./registrationStorageKey"

export type BittensorRegistration = "not-needed" | "registered" | "unregistered" | "unknown"

const isRegisteredQueryOptions = (networkId: string | null | undefined, address: string | null) =>
  queryOptions({
    queryKey: ["isRegisteredOnBittensor", networkId, address],
    queryFn: async () => {
      if (!networkId || !address) return null
      const finalizedHead = await api.subSend<HexString>(networkId, "chain_getFinalizedHead", [])
      const registration = await api.subSend<HexString | null>(networkId, "state_getStorage", [
        getBittensorPqRegistrationStorageKey(address),
        finalizedHead,
      ])
      return !!registration
    },
    enabled: !!networkId && !!address,
    refetchInterval: (query) => (query.state.data ? false : 6_000),
  })

const toRegistration = (
  isRotating: boolean,
  isRegistered: boolean | null | undefined
): BittensorRegistration => {
  if (!isRotating) return "not-needed"
  if (typeof isRegistered !== "boolean") return "unknown"
  return isRegistered ? "registered" : "unregistered"
}

const selectIsRegistered = (results: UseQueryResult<boolean | null>[]) =>
  results.map((result) => result.data)

export const useBittensorRegistrationCheck = (
  account: Account | null | undefined,
  networkId: string | null | undefined
) => {
  const isRotating = isAccountBittensorPqRotating(account)
  const { data, isError, errorUpdateCount, isFetchedAfterMount } = useQuery(
    isRegisteredQueryOptions(networkId, isRotating ? account.address : null)
  )
  const isRetryingWithoutAnswer = data === undefined && errorUpdateCount > 0
  return {
    registration: toRegistration(isRotating, data),
    hasCheckFailed: isError || isRetryingWithoutAnswer,
    isCachedAnswer: !isFetchedAfterMount,
  }
}

export const useBittensorRegistration = (
  account: Account | null | undefined,
  networkId: string | null | undefined
): BittensorRegistration => useBittensorRegistrationCheck(account, networkId).registration

export const shouldOfferRegistration = (registrations: BittensorRegistration[]) =>
  !registrations.includes("registered") && registrations.includes("unregistered")

export const useUnregisteredRotatingAddresses = (
  accounts: Account[],
  networkIds: readonly string[] = BITTENSOR_NETWORK_IDS
) => {
  const rotatingAddresses = useMemo(
    () => accounts.filter(isAccountBittensorPqRotating).map((account) => account.address),
    [accounts]
  )
  const isRegistered = useQueries({
    queries: rotatingAddresses.flatMap((address) =>
      networkIds.map((networkId) => isRegisteredQueryOptions(networkId, address))
    ),
    combine: selectIsRegistered,
  })

  return useMemo(
    () =>
      new Set(
        rotatingAddresses.filter(
          (_, i) =>
            !isRegistered
              .slice(i * networkIds.length, (i + 1) * networkIds.length)
              .some((registered) => registered === true)
        )
      ),
    [rotatingAddresses, isRegistered, networkIds.length]
  )
}

export const useActiveNetworkRegistrations = (account: Account | null | undefined) => {
  const isRotating = isAccountBittensorPqRotating(account)
  const networkIds = useBittensorNetworkIds()
  const isRegistered = useQueries({
    queries: networkIds.map((networkId) =>
      isRegisteredQueryOptions(networkId, isRotating ? account.address : null)
    ),
    combine: selectIsRegistered,
  })

  return useMemo(
    () =>
      networkIds.map((networkId, i) => ({
        networkId,
        registration: toRegistration(isRotating, isRegistered[i]),
      })),
    [networkIds, isRegistered, isRotating]
  )
}

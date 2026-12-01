import { getTransactionSerializable } from "@core/domains/ethereum/helpers"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useNetworkById } from "@ui/state/chaindata"
import { useMemo } from "react"
import { type PublicClient, serializeTransaction, type TransactionRequest } from "viem"

import { getEthL1DataFee } from "./getEthL1DataFee"

export const useEthEstimateL1DataFee = (
  publicClient: PublicClient | undefined,
  tx: TransactionRequest | undefined
) => {
  const evmNetwork = useNetworkById(publicClient?.chain?.id?.toString(), "ethereum")

  const serialized = useMemo(
    () =>
      tx && publicClient?.chain?.id
        ? serializeTransaction(getTransactionSerializable(tx, publicClient.chain.id))
        : null,
    [publicClient?.chain?.id, tx]
  )

  return useQuery({
    queryKey: ["useEthEstimateL1DataFee", publicClient?.chain?.id, serialized, evmNetwork?.id],
    queryFn: () => {
      if (!publicClient?.chain?.id || !serialized || !evmNetwork) return null
      return getEthL1DataFee(publicClient, evmNetwork, serialized)
    },
    placeholderData: keepPreviousData,
    refetchInterval: 6_000,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    enabled: !!publicClient?.chain?.id && !!serialized,
  })
}

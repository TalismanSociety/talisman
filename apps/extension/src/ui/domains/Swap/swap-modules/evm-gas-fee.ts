import { getTransactionSerializable } from "@core/domains/ethereum/helpers"
import type { EthNetwork } from "@talismn/chaindata-provider"
import { getEthL1DataFee } from "@ui/domains/Ethereum/getEthL1DataFee"
import { type Hex, type PublicClient, serializeTransaction } from "viem"

export type EvmGasFeeRequest = {
  account: `0x${string}`
  to: `0x${string}`
  data?: Hex
  value?: bigint
}

/**
 * What `request` is expected to cost in gas, in wei: the node's gas estimate at its gas price,
 * plus the L1 data fee when `network` is a rollup that charges one. Rejects when the gas cannot
 * be estimated. An L1 fee that cannot be read counts as 0, as the fee row is only an estimate.
 */
export const estimateEvmGasFeeWei = async (
  client: PublicClient,
  network: Pick<EthNetwork, "id" | "l2FeeType"> | null | undefined,
  { account, to, data, value = 0n }: EvmGasFeeRequest
): Promise<bigint> => {
  const [gasPrice, gas] = await Promise.all([
    client.getGasPrice(),
    client.estimateGas({ account, to, data, value }),
  ])
  const l1Fee = network?.l2FeeType
    ? await getEthL1DataFee(
        client,
        network,
        serializeTransaction(
          getTransactionSerializable(
            { type: "legacy", from: account, to, data, value, gas, gasPrice },
            Number(network.id)
          )
        )
      ).catch(() => 0n)
    : 0n
  return gasPrice * gas + l1Fee
}

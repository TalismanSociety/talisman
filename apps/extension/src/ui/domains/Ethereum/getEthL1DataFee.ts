import { log } from "@common/log"
import type { EthNetwork } from "@talismn/chaindata-provider"
import { getContract, type Hex, type PublicClient, parseAbi } from "viem"

// The GasPriceOracle is a predeploy at the same address on every OP-stack L2. It is inlined so
// the wallet needs no @eth-optimism/contracts-ts, which pulls in a large wagmi, WalletConnect
// and Coinbase dependency tree.
const OP_STACK_GAS_PRICE_ORACLE_ADDRESS = "0x420000000000000000000000000000000000000F" as const

const getL1FeeAbi = parseAbi(["function getL1Fee(bytes memory _data) view returns (uint256)"])

const getOpStackEthL1DataFee = async (
  publicClient: PublicClient,
  serializedTx: Hex
): Promise<bigint> => {
  try {
    const contract = getContract({
      address: OP_STACK_GAS_PRICE_ORACLE_ADDRESS,
      abi: getL1FeeAbi,
      client: { public: publicClient },
    })
    return await contract.read.getL1Fee([serializedTx])
  } catch (err) {
    log.error(err)
    throw new Error("Failed to get op-stack L1 data fee", { cause: err })
  }
}

const getScrollStackEthL1DataFee = async (
  publicClient: PublicClient,
  serializedTx: Hex,
  l1PriceOracleAddress: `0x${string}`
): Promise<bigint> => {
  try {
    const contract = getContract({
      address: l1PriceOracleAddress,
      abi: getL1FeeAbi,
      client: { public: publicClient },
    })
    return await contract.read.getL1Fee([serializedTx])
  } catch (err) {
    log.error(err)
    throw new Error("Failed to get op-stack L1 data fee", { cause: err })
  }
}

/**
 * The L1 data fee a rollup charges for the serialised transaction, in wei, read from the
 * network's gas price oracle: 0 on a network that charges none.
 */
export const getEthL1DataFee = async (
  publicClient: PublicClient,
  network: Pick<EthNetwork, "l2FeeType">,
  serializedTx: Hex
): Promise<bigint> => {
  switch (network.l2FeeType?.type) {
    case "op-stack":
      return getOpStackEthL1DataFee(publicClient, serializedTx)
    case "scroll":
      return getScrollStackEthL1DataFee(
        publicClient,
        serializedTx,
        network.l2FeeType.l1GasPriceOracle
      )
    default:
      return 0n
  }
}

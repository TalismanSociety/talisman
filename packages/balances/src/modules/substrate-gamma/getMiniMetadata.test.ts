import { parseMetadataRpc } from "@talismn/scale"
import { describe, expect, it } from "vitest"

import { fixtureHex } from "./__fixtures__"
import { getMiniMetadata } from "./getMiniMetadata"

const keptItems = (metadataRpc: `0x${string}`) => {
  const { unifiedMetadata } = parseMetadataRpc(metadataRpc)
  return {
    apis: unifiedMetadata.apis.map(({ name, methods }) => [name, methods.map((m) => m.name)]),
    storage: unifiedMetadata.pallets.map(({ name, storage }) => [
      name,
      storage?.items.map((item) => item.name),
    ]),
  }
}

describe("substrate-gamma getMiniMetadata", () => {
  it("keeps the gamma storage of spec 498 and the subnet names call, and no gamma runtime api", () => {
    const { data } = getMiniMetadata({
      networkId: "bittensor",
      specVersion: 498,
      metadataRpc: fixtureHex("metadata-498.scale.gz"),
    })
    if (!data) throw new Error("expected gamma mini-metadata for spec 498")

    expect(keptItems(data)).toEqual({
      apis: [["SubnetInfoRuntimeApi", ["get_all_dynamic_info"]]],
      storage: [
        [
          "SubtensorModule",
          [
            "Owner",
            "GammaEnabled",
            "SubnetGammaEnabled",
            "GammaDeposits",
            "ColdkeyGammaHotkeys",
            "GammaBalances",
          ],
        ],
      ],
    })
    expect(data.length).toBeLessThan(10_000)
  })

  it.each([
    ["bittensor", 497, "metadata-497.scale.gz"],
    ["polkadot", 2003000, "polkadot-metadata-v15.scale.gz"],
  ])(
    "has no data for %s at spec %i, which has no GammaBalances",
    (networkId, specVersion, name) => {
      expect(
        getMiniMetadata({ networkId, specVersion, metadataRpc: fixtureHex(name) })
      ).toMatchObject({ source: "substrate-gamma", chainId: networkId, data: null })
    }
  )
})

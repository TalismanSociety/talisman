# @talismn/chain-connectors

RPC connections to the networks that the Talisman wallet supports, one connector per platform:

- `ChainConnectorDot`: Polkadot SDK chains, over `@polkadot-api/substrate-client` and `@polkadot-api/ws-provider`
- `ChainConnectorEth`: EVM networks, viem clients per network (`getPublicClientForEvmNetwork`, cached; `getWalletClientForEvmNetwork`)
- `ChainConnectorSol`: Solana networks, `@solana/kit` RPC and transport per network (`getRpc`, `getTransport`, cached). The transport fails over through the network's RPCs in order and sends the next request to the RPC that answered last.

The `*Stub` variants connect to a single network from its RPC list, without chaindata.

`ChainConnectorDotPapi` runs over a dapp's polkadot-api clients instead of opening sockets of its own. A dapp that uses `@talismn/balances` next to polkadot-api then has one socket per chain:

```ts
const chainConnector = new ChainConnectorDotPapi((networkId) => clients[networkId])
```

Each `state_subscribeStorage` subscription queries its keys once per new best block and reports changes. A `state_subscribeRuntimeVersion` subscription reads the version at the first block, on runtime upgrades and when the block sequence breaks. It reports changes to the spec version.

Pass a client for every Polkadot SDK network that balances is enabled on, connected to full nodes over a websocket: balances uses the legacy JSON-RPC methods (`state_queryStorageAt`, `state_call`, `state_getKeysPaged`, …), which light clients do not serve. Keep each client alive as long as the connector, and change its RPCs with the provider's `switch()` rather than by recreating it: a subscription stays on the client it started with, and a destroyed client gives no signal, so its subscriptions stop updating.

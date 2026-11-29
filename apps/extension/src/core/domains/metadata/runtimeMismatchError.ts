export class RuntimeMismatchError extends Error {
  readonly runtimeSpecVersion: number

  constructor(chainName: string, payloadSpecVersion: number, runtimeSpecVersion: number) {
    super(
      `This transaction was built for runtime ${payloadSpecVersion} of ${chainName}, but the network runs ${runtimeSpecVersion}. Reload and try again.`
    )
    this.name = "RuntimeMismatchError"
    this.runtimeSpecVersion = runtimeSpecVersion
  }
}

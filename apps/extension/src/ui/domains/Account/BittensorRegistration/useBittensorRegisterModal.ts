import { createGlobalOpenClose } from "@ui/hooks/createGlobalOpenClose"

export type BittensorRegisterOpenOptions = {
  address: string
  networkId?: string
  entry: "portfolio" | "receive"
}

export const [useBittensorRegisterModal] = createGlobalOpenClose<BittensorRegisterOpenOptions>()

import {
  BittensorCircleBorderedLogo,
  EthereumCircleLogo,
  PolkadotCircleLogo,
  SolanaCircleBorderedLogo,
} from "@ui/theme/logos"
import { cn } from "@ui/util/cn"
import { type FC, type ReactNode, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  type AccountKind,
  type AccountKindId,
  getAccountKind,
  isQuantumResistantKind,
} from "./accountKinds"

const AccountTypeButton: FC<{
  className?: string
  icon: ReactNode
  title: ReactNode
  subtitle: ReactNode
  disabled?: boolean
  onClick: () => void
}> = ({ className, icon, title, subtitle, disabled, onClick }) => (
  <button
    type="button"
    className={cn(
      "allow-focus flex h-32 items-center gap-6 rounded bg-field px-6 text-left",
      disabled && "text-body-secondary opacity-40",
      !disabled && "hover:bg-grey-800",
      className
    )}
    disabled={disabled}
    onClick={onClick}
  >
    <div className="text-xl">{icon}</div>
    <div className="flex grow flex-col justify-center gap-2">
      <div className="text-base text-body">{title}</div>
      <div className="text-body-secondary text-xs">{subtitle}</div>
    </div>
  </button>
)

export type AccountKindTileId = Extract<
  AccountKindId,
  "ethereum" | "substrate" | "solana" | "quantum-resistant"
>

const DEFAULT_KINDS: readonly AccountKindTileId[] = ["ethereum", "substrate", "solana"]

type AccountKindSelectorProps = {
  kinds?: readonly AccountKindTileId[]
  defaultValue?: AccountKind
  onChange: (value: AccountKind) => void
  className?: string
}

export const AccountKindSelector = ({
  kinds = DEFAULT_KINDS,
  defaultValue,
  onChange,
  className,
}: AccountKindSelectorProps) => {
  const { t } = useTranslation()
  const [selectedId, setSelectedId] = useState<AccountKindId | undefined>(defaultValue?.id)

  useEffect(() => {
    if (selectedId) onChange(getAccountKind(selectedId))
  }, [onChange, selectedId])

  const tiles: Record<AccountKindTileId, { icon: ReactNode; title: string; subtitle: string }> = {
    "ethereum": {
      icon: <EthereumCircleLogo />,
      title: t("Ethereum"),
      subtitle: t("Ethereum, Base, zkSync, Arbitrum, BSC, and all EVM chains"),
    },
    "substrate": {
      icon: (
        <div className="flex items-center">
          <PolkadotCircleLogo />
          <BittensorCircleBorderedLogo className="-ml-8" />
        </div>
      ),
      title: t("Substrate"),
      subtitle: t("Polkadot, Bittensor, and other Substrate chains"),
    },
    "solana": {
      icon: <SolanaCircleBorderedLogo />,
      title: t("Solana"),
      subtitle: t("Solana Mainnet and testnets"),
    },
    "quantum-resistant": {
      icon: <BittensorCircleBorderedLogo />,
      title: t("Quantum-resistant"),
      subtitle: t("Bittensor only, 24-word recovery phrases"),
    },
  }

  const isSelected = (id: AccountKindTileId) =>
    selectedId === id ||
    (!!selectedId &&
      isQuantumResistantKind(getAccountKind(id)) &&
      isQuantumResistantKind(getAccountKind(selectedId)))

  return (
    <div className={cn("grid w-full grid-cols-2 gap-10", className)}>
      {kinds.map((id) => (
        <AccountTypeButton
          key={id}
          className={cn(isSelected(id) ? "border-body" : "border-body-secondary/20", "border")}
          icon={tiles[id].icon}
          title={tiles[id].title}
          subtitle={
            <div className="line-clamp-2" data-testid={`account-platform-selector-${id}`}>
              {tiles[id].subtitle}
            </div>
          }
          onClick={() => setSelectedId(id)}
        />
      ))}
    </div>
  )
}

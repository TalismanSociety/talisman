import { GlobeIcon, ToolbarSortIcon } from "@talismn/icons"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuOptionItem,
  ContextMenuTrigger,
} from "@ui/components/ContextMenu"
import { SearchInput } from "@ui/components/SearchInput"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import type { NetworkOption } from "@ui/state/portfolio"
import {
  setPortfolioNetworkFilter,
  setPortfolioSearch,
  useAllNetworkOptions,
  usePortfolioBalances,
  usePortfolioNetworkFilter,
  usePortfolioSearch,
} from "@ui/state/portfolio"
import { useSetting } from "@ui/state/settings"
import { cn } from "@ui/util/cn"
import { IS_POPUP } from "@ui/util/constants"
import { t } from "i18next"
import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { NetworkLogo } from "../Networks/NetworkLogo"
import { holdsGammaBorrowed } from "./holdsGammaBorrowed"
import { NetworkOptionsModal } from "./NetworkOptionsModal"
import { PortfolioToolbarButton } from "./PortfolioToolbarButton"

const NetworkFilterButton = () => {
  const allNetworkOptions = useAllNetworkOptions()
  const networkFilter = usePortfolioNetworkFilter()
  const { allBalances } = usePortfolioBalances()
  const { isOpen, open, close } = useOpenClose()

  const networkOptions = useMemo<NetworkOption[]>(() => {
    const networkIds = new Set(
      allBalances.each
        .filter((b) => !!b.total.planck || holdsGammaBorrowed(b))
        .map((b) => b.networkId)
    )
    return allNetworkOptions.filter((n) => n.networkIds.some((id) => networkIds.has(id)))
  }, [allBalances, allNetworkOptions])

  const handleChange = useCallback(
    (option: NetworkOption | null) => {
      setPortfolioNetworkFilter(option ?? undefined)
      close()
    },
    [close]
  )

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <PortfolioToolbarButton onClick={open} className={cn(networkFilter && "text-primary")}>
            {networkFilter ? (
              <NetworkLogo className="text-base" networkId={networkFilter.networkIds[0]} />
            ) : (
              <GlobeIcon />
            )}
          </PortfolioToolbarButton>
        </TooltipTrigger>
        <TooltipContent>
          {networkFilter ? networkFilter.name : t("Filter by network")}
        </TooltipContent>
      </Tooltip>
      <NetworkOptionsModal
        onChange={handleChange}
        isOpen={isOpen}
        onClose={close}
        options={networkOptions}
        selected={networkFilter ?? null}
      />
    </>
  )
}

const PortfolioSearch = () => {
  const { t } = useTranslation()
  const search = usePortfolioSearch()

  return (
    <SearchInput
      containerClassName={cn(
        "h-16 w-full rounded-sm border border-field bg-field! px-4! text-xs ring-transparent focus-within:border-grey-700",
        "[&>button>svg]:size-10 [&>input]:text-sm [&>svg]:size-8",
        "@2xl:[&>input]:text-base @2xl:[&>svg]:size-10",
        IS_POPUP ? "w-full" : "max-w-93.5"
      )}
      placeholder={t("Search")}
      onChange={setPortfolioSearch}
      initialValue={search}
    />
  )
}

const TokensSortButton = () => {
  const { t } = useTranslation()
  const [sortBy, setSortBy] = useSetting("tokensSortBy")

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <PortfolioToolbarButton>
                <ToolbarSortIcon />
              </PortfolioToolbarButton>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuOptionItem
                label={t("Total")}
                selected={sortBy === "total"}
                onClick={() => setSortBy("total")}
              />
              <ContextMenuOptionItem
                label={t("Available")}
                selected={sortBy === "available"}
                onClick={() => setSortBy("available")}
              />
              <ContextMenuOptionItem
                label={t("Locked")}
                selected={sortBy === "locked"}
                onClick={() => setSortBy("locked")}
              />
              <ContextMenuOptionItem
                label={t("Symbol")}
                selected={sortBy === "name"}
                onClick={() => setSortBy("name")}
              />
            </ContextMenuContent>
          </ContextMenu>
        </span>
      </TooltipTrigger>
      <TooltipContent>{t("Sort")}</TooltipContent>
    </Tooltip>
  )
}

export const PortfolioToolbarTokens = () => {
  return (
    <div className="@container flex h-16 w-full min-w-75 shrink-0 items-center justify-between gap-4 overflow-hidden">
      <div className="flex grow items-center overflow-hidden">
        <PortfolioSearch />
      </div>
      <div className="flex shrink-0 gap-4">
        {!IS_POPUP && <TokensSortButton />}
        <NetworkFilterButton />
      </div>
    </div>
  )
}

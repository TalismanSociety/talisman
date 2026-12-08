import type { Nft, NftCollection } from "@core/domains/nfts/exports"
import { StarIcon } from "@talismn/icons"
import { SuspenseTracker } from "@ui/components/SuspenseTracker"
import { useDateFnsLocale } from "@ui/hooks/useDateFnsLocale"
import { useIntersection } from "@ui/hooks/useIntersection"
import { useIsFavoriteNft, useNftCollection } from "@ui/state/nfts"
import { useSetting } from "@ui/state/settings"
import { format } from "date-fns/format"
import { type FC, Suspense, useCallback, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { NftDialog } from "../NftDialog"
import { NftImage } from "../NftImage"
import { NftTile } from "../NftTile"
import { usePortfolioNavigation } from "../usePortfolioNavigation"
import { getNftQuantity } from "./helpers"

export const DashboardNftCollection = () => {
  const [viewMode] = useSetting("nftsViewMode")

  const [dialogNftId, setDialogNftId] = useState<string | null>(null)

  const handleNftClick = useCallback((nft: Nft) => {
    setDialogNftId(nft?.id)
  }, [])

  return (
    <div>
      <Suspense fallback={<SuspenseTracker name="DashboardNftCollection" />}>
        {viewMode === "list" ? (
          <NftsRows onNftClick={handleNftClick} />
        ) : (
          <NftsTiles onNftClick={handleNftClick} />
        )}
      </Suspense>
      <NftDialog nftId={dialogNftId} onDismiss={() => setDialogNftId(null)} />
    </div>
  )
}

const NoNftFound = () => {
  const { t } = useTranslation()
  const { selectedAccount, selectedFolder } = usePortfolioNavigation()

  const msg = useMemo(
    () =>
      selectedAccount
        ? t("No NFTs found for this account")
        : selectedFolder
          ? t("No NFTs found for this folder")
          : t("No NFTs found"),
    [selectedAccount, selectedFolder, t]
  )

  return <div className="rounded bg-field px-8 py-36 text-center text-body-secondary">{msg}</div>
}

const NftRowInner: FC<{ collection: NftCollection; nft: Nft; onClick: () => void }> = ({
  collection,
  nft,
  onClick,
}) => {
  const { t } = useTranslation()
  const locale = useDateFnsLocale()

  const isFavorite = useIsFavoriteNft(nft.id)

  return (
    <button
      type="button"
      onClick={onClick}
      className="grid h-32 w-full grid-cols-3 items-center gap-4 rounded-sm bg-grey-900 px-8 text-left hover:bg-grey-800"
    >
      <div className="flex items-center gap-6 overflow-hidden">
        <NftImage
          className="size-16"
          src={nft.previewUrl}
          isPending={nft.isMetadataPending}
          alt={collection.name ?? ""}
        />
        <div className="flex grow gap-2 overflow-hidden">
          <div className="truncate font-bold text-base">{nft.name}</div>
          {isFavorite ? <StarIcon className="shrink-0 fill-[#D5FF5C] stroke-[#D5FF5C]" /> : null}
        </div>
      </div>
      <div className="truncate text-right">{nft.tokenId ? `#${nft.tokenId}` : null}</div>
      <div className="text-right">
        {nft.updatedAt ? format(new Date(nft.updatedAt), "P", { locale }) : t("N/A")}
      </div>
    </button>
  )
}

const NftRow: FC<{ collection: NftCollection; nft: Nft; onClick: () => void }> = (props) => {
  const refContainer = useRef<HTMLDivElement>(null)
  const intersection = useIntersection(refContainer, {
    root: null,
    rootMargin: "1000px",
  })

  return (
    <div ref={refContainer} className="h-32">
      {intersection?.isIntersecting ? <NftRowInner {...props} /> : null}
    </div>
  )
}

const NftsRows: FC<{ onNftClick: (nft: Nft) => void }> = ({ onNftClick }) => {
  const { collectionId } = useParams()
  const { t } = useTranslation()
  const { collection, nfts } = useNftCollection(collectionId)

  if (!nfts.length) return <NoNftFound />

  return (
    <div>
      <div className="mb-2 grid w-full grid-cols-3 items-center gap-4 px-8 text-left text-body-disabled text-sm">
        <div className="pl-[2.75rem]">{t("Name")}</div>
        <div className="text-right">{t("Token ID")}</div>
        <div className="text-right">{t("Updated on")}</div>
      </div>

      <div className="flex flex-col gap-4">
        {!!collection &&
          nfts.map((nft) => (
            <NftRow
              key={nft.id}
              collection={collection}
              nft={nft}
              onClick={() => onNftClick(nft)}
            />
          ))}
      </div>
    </div>
  )
}

const NftTileInner: FC<{ collection: NftCollection; nft: Nft; onClick: () => void }> = ({
  nft,
  onClick,
}) => {
  // favorites are the first ones in the list, can check just the first one
  const isFavorite = useIsFavoriteNft(nft.id)

  return (
    <NftTile
      isFavorite={isFavorite}
      imageUrl={nft.previewUrl}
      isImagePending={nft.isMetadataPending}
      onClick={onClick}
      label={nft.name ?? (nft.tokenId ? `#${nft.tokenId}` : "")}
      networkIds={[nft.networkId]}
      count={getNftQuantity(nft)}
    />
  )
}

const NftTileItem: FC<{ collection: NftCollection; nft: Nft; onClick: () => void }> = (props) => {
  const refContainer = useRef<HTMLDivElement>(null)
  const intersection = useIntersection(refContainer, {
    root: null,
    rootMargin: "1000px",
  })

  return (
    <div ref={refContainer} className="size-55">
      {intersection?.isIntersecting ? <NftTileInner {...props} /> : null}
    </div>
  )
}

const NftsTiles: FC<{ onNftClick: (nft: Nft) => void }> = ({ onNftClick }) => {
  const { collectionId } = useParams()
  const { collection, nfts } = useNftCollection(collectionId)

  if (!nfts.length) return <NoNftFound />

  return (
    <div className="flex flex-wrap gap-12">
      {!!collection &&
        nfts.map((nft) => (
          <NftTileItem
            key={`${collection.id}-${nft.id}`}
            collection={collection}
            nft={nft}
            onClick={() => onNftClick(nft)}
          />
        ))}
    </div>
  )
}

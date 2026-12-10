import { accountMoveOf } from "@common/analytics/accounts"
import type { AccountsCatalogTree } from "@core/domains/accounts/helpers.catalog"
import type { Account } from "@core/domains/keyring/exports"
import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { notify } from "@ui/components/Notifications"
import { isEqual } from "lodash-es"
import { type CSSProperties, type FC, useCallback, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { KeyboardSensor, MouseSensor } from "./DragAndDrop"
import { TreeItem, TreeItems } from "./TreeItems"
import type { UiTree, UiTreePosition } from "./types"
import { folderIdOf, getTreeItemsMap, moveTreeItem, uiTreeToDataTree } from "./util"

const DRAGGED_OVERLAY_STYLE: CSSProperties = {
  opacity: 0.95,
  outline: "1px solid #383838",
  borderRadius: 8,
}

const DRAGGED_OVERLAY_Z_INDEX_BELOW_DRAWERS_AND_MODALS = 1

export const ManageAccountsList: FC<{
  accounts: Account[]
  balanceTotalPerAccount: Record<string, number>
  treeName: AccountsCatalogTree
  tree: UiTree
}> = ({ accounts, balanceTotalPerAccount, treeName, tree }) => {
  const { t } = useTranslation()
  const [items, setItems] = useState(() => tree ?? [])
  useEffect(() => {
    setItems(tree ?? [])
  }, [tree])

  const itemsMap = useMemo(() => getTreeItemsMap(items), [items])

  const [draggedItemId, setDraggedItemId] = useState<string | null>(null)

  const draggedItem = useMemo(
    () => (draggedItemId ? itemsMap[draggedItemId] : null),
    [draggedItemId, itemsMap]
  )

  const isDraggedItemInFolder = useMemo(
    () => !!draggedItem && !items.some((i) => i.id === draggedItem.id),
    [draggedItem, items]
  )

  const isDraggingFolder = useMemo(() => draggedItem?.type === "folder", [draggedItem?.type])

  const sensors = useSensors(useSensor(MouseSensor), useSensor(KeyboardSensor))

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setDraggedItemId(event.active.id as string)
  }, [])

  const handleDragEnd = useCallback(
    async ({ active, over }: DragEndEvent) => {
      if (active.id && over?.data.current) {
        try {
          // reorder
          const newItems = moveTreeItem(
            items,
            active.id as string,
            over.data.current as UiTreePosition
          )
          // asynchronously update backend
          await api.accountsCatalogRunActions([
            { type: "reorder", tree: treeName, items: uiTreeToDataTree(newItems) },
          ])
          const { parentId } = over.data.current as UiTreePosition
          if (!isEqual(newItems, items))
            track("account_moved", {
              item: itemsMap[active.id as string]?.type ?? "account",
              action: accountMoveOf(
                folderIdOf(items, active.id as string),
                parentId === "root" ? undefined : parentId
              ),
              tree: treeName,
            })

          setItems(newItems)
        } catch (err) {
          notify({
            type: "error",
            title: t("Error"),
            subtitle: t("Failed to reorder"),
            cause: err,
          })
        }
      }

      return setDraggedItemId(null)
    },
    [items, itemsMap, t, treeName]
  )

  return (
    <div className="isolate">
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <TreeItems
          treeName={treeName}
          parentId="root"
          items={items}
          disableFolderDrop={isDraggingFolder}
          accounts={accounts}
          balanceTotalPerAccount={balanceTotalPerAccount}
        />

        {draggedItem
          ? createPortal(
              <DragOverlay
                style={DRAGGED_OVERLAY_STYLE}
                zIndex={DRAGGED_OVERLAY_Z_INDEX_BELOW_DRAWERS_AND_MODALS}
              >
                <TreeItem
                  treeName={treeName}
                  item={draggedItem}
                  isDragged
                  isInFolder={isDraggedItemInFolder}
                  disableFolderDrop={true}
                  accounts={accounts}
                  balanceTotalPerAccount={balanceTotalPerAccount}
                />
              </DragOverlay>,
              document.getElementById("main") ?? document.body
            )
          : null}
      </DndContext>
      {!items.filter((i) => i.isVisible).length && (
        <div className="flex h-40 items-center justify-center rounded bg-grey-850 text-body-disabled text-sm">
          {t("No accounts found")}
        </div>
      )}
    </div>
  )
}

import { FloatingFocusManager, useFloating } from "@floating-ui/react"
import { Transition, TransitionChild } from "@headlessui/react"
import {
  OverlayAnalyticsContext,
  useOverlayAnalytics,
} from "@ui/hooks/analytics/useOverlayAnalytics"
import { DismissLayerContext, useDismissOnEscape } from "@ui/hooks/useDismissOnEscape"
import { type OpenCloseStatus, OpenCloseStatusProvider } from "@ui/hooks/useOpenCloseStatus"
import { cn } from "@ui/util/cn"
import {
  createContext,
  type FC,
  type MouseEventHandler,
  type ReactNode,
  Suspense,
  use,
  useCallback,
  useId,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

const IsInsideModalContext = createContext(false)
const ModalTitleIdContext = createContext<string | undefined>(undefined)

export const useModalTitleId = () => use(ModalTitleIdContext)

const useFocusReturnTarget = (isOpen: boolean) => {
  const wasOpen = useRef(false)
  const opener = useRef<HTMLElement | null>(null)
  if (isOpen && !wasOpen.current) {
    const focused = document.activeElement
    opener.current = focused instanceof HTMLElement && focused !== document.body ? focused : null
  }
  wasOpen.current = isOpen
  if (!opener.current) return false
  return opener.current.isConnected ? opener : true
}

type ModalProps = {
  analyticsId: string
  children: ReactNode
  isOpen?: boolean
  className?: string
  containerId?: string
  anchor?: "center" | "bottom"
  onDismiss?: () => void
}

export const Modal: FC<ModalProps> = ({
  analyticsId,
  isOpen = false,
  anchor = "center",
  className,
  containerId,
  children,
  onDismiss,
}) => {
  const isInsideModal = use(IsInsideModalContext)
  const [status, setStatus] = useState<OpenCloseStatus>("closed")
  const titleId = useId()
  const { refs, context } = useFloating({ open: isOpen })
  const returnFocus = useFocusReturnTarget(isOpen)
  const backdrop = useRef<HTMLDivElement>(null)
  const overlay = useOverlayAnalytics({ id: analyticsId, isOpen: !!isOpen })
  const dismissLayer = useDismissOnEscape(!!isOpen, overlay.dismissVia("escape", onDismiss))
  const dismissByBackdrop = overlay.dismissVia("backdrop", onDismiss)

  const handleDismiss: MouseEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (!dismissByBackdrop) return
      e.stopPropagation()
      dismissByBackdrop()
    },
    [dismissByBackdrop]
  )

  const container = (containerId && document.getElementById(containerId)) || document.body

  return createPortal(
    <Transition show={!!isOpen} appear>
      <TransitionChild
        as="div"
        ref={backdrop}
        className={cn(
          "top-0 left-0 z-20 h-full w-full bg-grey-900/50",
          !isInsideModal && "backdrop-blur-xs",
          containerId ? "absolute" : "fixed",
          onDismiss && "cursor-pointer"
        )}
        enter="ease-out duration-300"
        enterFrom="opacity-0"
        enterTo="opacity-100"
        leave="ease-in duration-300"
        leaveFrom="opacity-100"
        leaveTo="opacity-0"
        onClick={handleDismiss}
      ></TransitionChild>
      <div
        className={cn(
          "top-0 left-0 z-20 h-full w-full overflow-hidden",
          "pointer-events-none flex flex-col items-center",
          containerId ? "absolute" : "fixed",
          anchor === "center" && "justify-center",
          anchor === "bottom" && "justify-end"
        )}
      >
        <FloatingFocusManager
          context={context}
          initialFocus={refs.floating}
          returnFocus={returnFocus}
          outsideElementsInert={isOpen}
          getInsideElements={() => (backdrop.current ? [backdrop.current] : [])}
        >
          <TransitionChild
            as="div"
            ref={refs.setFloating}
            role="dialog"
            aria-modal
            aria-labelledby={titleId}
            className={cn(
              "pointer-events-auto overflow-hidden outline-none",
              containerId ? "max-h-full max-w-full" : "max-h-dvh max-w-dvw",
              className
            )}
            enter="ease-out duration-200"
            enterFrom="opacity-0 scale-90"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
            beforeEnter={() => setStatus("opening")}
            afterEnter={() => setStatus("open")}
            beforeLeave={() => setStatus("closing")}
            afterLeave={() => setStatus("closed")}
          >
            <OverlayAnalyticsContext value={overlay.layer}>
              <OpenCloseStatusProvider status={status}>
                <DismissLayerContext value={dismissLayer}>
                  <IsInsideModalContext value>
                    <ModalTitleIdContext value={titleId}>
                      <Suspense fallback={null}>{children}</Suspense>
                    </ModalTitleIdContext>
                  </IsInsideModalContext>
                </DismissLayerContext>
              </OpenCloseStatusProvider>
            </OverlayAnalyticsContext>
          </TransitionChild>
        </FloatingFocusManager>
      </div>
    </Transition>,
    container
  )
}

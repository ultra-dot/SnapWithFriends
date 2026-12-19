import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_BOOTH_SETTINGS,
  type BoothSettings,
  type CompositeResult,
  type EventProfile,
  type FilterId,
  type FrameTemplate,
  type GuestInfoData,
  type PaymentReceiptInfo,
  type PrintJobPaymentInfo,
  type ReviewAddOnInfo,
  type SavedCapture,
  type ScreenId,
  type SlotEditConfig
} from '../../shared/types'
import { stopAllActiveCameraStreams } from './adapters/cameraAdapter'
import { OperatorModal } from './components/OperatorModal'
import { PinModal } from './components/PinModal'
import { BrandingProvider } from './components/SwfLogo'
import { CaptureScreen } from './screens/CaptureScreen'
import { FrameSelectionScreen } from './screens/FrameSelectionScreen'
import { GuestInfoScreen } from './screens/GuestInfoScreen'
import { IdleScreen } from './screens/IdleScreen'
import { PaymentScreen } from './screens/PaymentScreen'
import { PrintingScreen } from './screens/PrintingScreen'
import { ReviewScreen } from './screens/ReviewScreen'
import {
  buildKioskThemeVars,
  hasCustomBackgroundMedia
} from './utils/customTheme'

export function App() {
  const [settings, setSettings] = useState<BoothSettings>(DEFAULT_BOOTH_SETTINGS)
  const [regularFrames, setRegularFrames] = useState<FrameTemplate[]>([])
  const [kioskFrames, setKioskFrames] = useState<FrameTemplate[]>([])
  const [events, setEvents] = useState<EventProfile[]>([])
  const [screen, setScreen] = useState<ScreenId>('idle')

  // Session state
  const [sessionId, setSessionId] = useState('')
  const [sessionEventId, setSessionEventId] = useState<string | null>(null)
  const [sessionEventName, setSessionEventName] = useState<string | null>(null)
  const [qrUrl, setQrUrl] = useState('')
  const [copies, setCopies] = useState(1)
  const [selectedFrame, setSelectedFrame] = useState<FrameTemplate | null>(null)
  const [skippedFrameSelect, setSkippedFrameSelect] = useState(false)
  const [frameFirstFlow, setFrameFirstFlow] = useState(false)
  const [captures, setCaptures] = useState<SavedCapture[]>([])
  const [liveClips, setLiveClips] = useState<
    Array<HTMLCanvasElement[] | null>
  >([])
  const [liveVideo, setLiveVideo] = useState<{
    filePath: string
    mediaUrl: string
  } | null>(null)
  const [slotEdits, setSlotEdits] = useState<SlotEditConfig[] | null>(null)
  const [retakeShotIndex, setRetakeShotIndex] = useState<number | null>(null)
  const [retakesUsed, setRetakesUsed] = useState(0)
  const [compositeResult, setCompositeResult] =
    useState<CompositeResult | null>(null)
  const [selectedFilter, setSelectedFilter] = useState<FilterId>('original')
  const [guestInfo, setGuestInfo] = useState<GuestInfoData | null>(null)
  const [paymentReceipt, setPaymentReceipt] =
    useState<PaymentReceiptInfo | null>(null)
  const [reviewAddOn, setReviewAddOn] = useState<ReviewAddOnInfo | null>(null)

  // Operator modals
  const [showPinModal, setShowPinModal] = useState(false)
  const [showOperatorModal, setShowOperatorModal] = useState(false)

  const refreshAll = useCallback(async () => {
    const [loadedSettings, regFrames, activeKioskFrames, loadedEvents] =
      await Promise.all([
        window.swfApi.getSettings(),
        window.swfApi.listFrames(),
        window.swfApi.listKioskFrames(),
        window.swfApi.listEvents()
      ])
    setSettings(loadedSettings)
    setRegularFrames(regFrames)
    setKioskFrames(activeKioskFrames)
    setEvents(loadedEvents)
  }, [])

  useEffect(() => {
    refreshAll().catch(() => {})
  }, [refreshAll])

  // Safety guarantee: hardware camera must never stay active outside CaptureScreen
  useEffect(() => {
    if (screen !== 'capture') {
      stopAllActiveCameraStreams()
    }
  }, [screen])

  const activeEvent = useMemo(
    () =>
      settings.mode === 'special-event' && settings.activeEventId
        ? events.find((e) => e.id === settings.activeEventId) ?? null
        : null,
    [settings.mode, settings.activeEventId, events]
  )

  const handleUpdateSettings = useCallback(
    async (patch: Partial<BoothSettings>) => {
      const updated = await window.swfApi.updateSettings(patch)
      setSettings(updated)
      const activeKioskFrames = await window.swfApi.listKioskFrames()
      setKioskFrames(activeKioskFrames)
    },
    []
  )

  const resetToIdle = useCallback(() => {
    setScreen('idle')
    setSessionId('')
    setSessionEventId(null)
    setSessionEventName(null)
    setQrUrl('')
    setSelectedFrame(null)
    setSkippedFrameSelect(false)
    setFrameFirstFlow(false)
    setCaptures([])
    setLiveClips([])
    setLiveVideo(null)
    setSlotEdits(null)
    setRetakeShotIndex(null)
    setRetakesUsed(0)
    setCompositeResult(null)
    setSelectedFilter('original')
    setGuestInfo(null)
    setPaymentReceipt(null)
    setReviewAddOn(null)
    setCopies(activeEvent?.defaultCopies ?? settings.defaultPrintCopies)
  }, [activeEvent?.defaultCopies, settings.defaultPrintCopies])

  const shouldShowGuestInfo = Boolean(
    settings.guestInfo?.enabled &&
      (settings.guestInfo.nameField !== 'hidden' ||
        settings.guestInfo.emailField !== 'hidden' ||
        settings.guestInfo.whatsappField !== 'hidden')
  )

  const proceedAfterGuestInfo = useCallback(
    (framesToUse: FrameTemplate[]) => {
      const frameHasPrice = (f: FrameTemplate | null | undefined) =>
        Boolean(f && typeof f.price === 'number' && f.price > 0)

      const enabledFrames = framesToUse.filter((f) => f.enabled)
      const anyCustomFramePrice = enabledFrames.some(frameHasPrice)

      if (settings.mode === 'special-event' && activeEvent) {
        setCopies(activeEvent.defaultCopies)
        setFrameFirstFlow(true)
        if (activeEvent.autoSkipSingleFrame && enabledFrames.length === 1) {
          const singleFrame = enabledFrames[0]
          setSelectedFrame(singleFrame)
          setSkippedFrameSelect(true)
          setScreen(frameHasPrice(singleFrame) ? 'payment' : 'capture')
          return
        }
        setScreen('frame-select')
        return
      }

      setCopies(settings.defaultPrintCopies)
      if (settings.mode === 'event') {
        setFrameFirstFlow(true)
        setScreen('frame-select')
      } else if (anyCustomFramePrice) {
        // Self-service with per-frame pricing: choose frame first so QRIS matches frame price
        setFrameFirstFlow(true)
        setScreen('frame-select')
      } else {
        setFrameFirstFlow(false)
        setScreen('payment')
      }
    },
    [settings.mode, settings.defaultPrintCopies, activeEvent]
  )

  const startNewSession = useCallback(async () => {
    const [created, freshKioskFrames] = await Promise.all([
      window.swfApi.createSession(),
      window.swfApi.listKioskFrames()
    ])
    setKioskFrames(freshKioskFrames)
    setSessionId(created.sessionId)
    setSessionEventId(created.eventId)
    setSessionEventName(created.eventName)
    setQrUrl(created.qrUrl)
    setCaptures([])
    setLiveClips([])
    setLiveVideo(null)
    setSlotEdits(null)
    setRetakeShotIndex(null)
    setRetakesUsed(0)
    setCompositeResult(null)
    setSelectedFilter('original')
    setGuestInfo(null)
    setPaymentReceipt(null)
    setReviewAddOn(null)
    setSkippedFrameSelect(false)

    if (shouldShowGuestInfo) {
      setScreen('guest-info')
      return
    }

    proceedAfterGuestInfo(freshKioskFrames)
  }, [shouldShowGuestInfo, proceedAfterGuestInfo])

  const themeClass = settings.themePreset === 'dark' ? 'swf-theme-dark' : ''
  const customTheme = settings.customTheme ?? DEFAULT_BOOTH_SETTINGS.customTheme
  const isCustomBgActive =
    hasCustomBackgroundMedia(customTheme) &&
    (customTheme.backgroundScope === 'all-screens' || screen === 'idle')

  const { style: kioskThemeStyle, preferWhiteLogo } = useMemo(
    () =>
      buildKioskThemeVars(customTheme, settings.themePreset, isCustomBgActive),
    [customTheme, settings.themePreset, isCustomBgActive]
  )

  const brandingContextValue = useMemo(
    () => ({
      customLogoUrl: customTheme.customLogoUrl,
      preferWhiteLogo
    }),
    [customTheme.customLogoUrl, preferWhiteLogo]
  )

  return (
    <div className={themeClass}>
      <BrandingProvider value={brandingContextValue}>
        <div
          className={isCustomBgActive ? 'swf-custom-bg' : ''}
          style={kioskThemeStyle}
        >
          {/* Fixed Custom Background Layer (Solid Color / Image / Looping Video) */}
          {isCustomBgActive && customTheme.backgroundMode === 'color' && (
            <div
              className="fixed inset-0 z-0 pointer-events-none"
              style={{ background: customTheme.backgroundColor }}
            />
          )}

          {isCustomBgActive &&
            customTheme.backgroundMode === 'image' &&
            customTheme.backgroundUrl && (
              <>
                <img
                  src={customTheme.backgroundUrl}
                  alt=""
                  draggable={false}
                  className="fixed inset-0 w-full h-full object-cover z-0 pointer-events-none select-none"
                />
                {customTheme.overlayOpacity > 0 && (
                  <div
                    className="fixed inset-0 z-0 pointer-events-none"
                    style={{
                      background: `rgba(0, 0, 0, ${customTheme.overlayOpacity})`
                    }}
                  />
                )}
              </>
            )}

          {isCustomBgActive &&
            customTheme.backgroundMode === 'video' &&
            customTheme.backgroundUrl && (
              <>
                <video
                  key={customTheme.backgroundUrl}
                  src={customTheme.backgroundUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="fixed inset-0 w-full h-full object-cover z-0 pointer-events-none select-none"
                />
                {customTheme.overlayOpacity > 0 && (
                  <div
                    className="fixed inset-0 z-0 pointer-events-none"
                    style={{
                      background: `rgba(0, 0, 0, ${customTheme.overlayOpacity})`
                    }}
                  />
                )}
              </>
            )}

          {screen === 'idle' && (
            <IdleScreen
              settings={settings}
              frames={kioskFrames}
              eventTitle={activeEvent?.showTitleOnIdle ? activeEvent.name : null}
              onStart={startNewSession}
              onOpenOperatorPin={() => setShowPinModal(true)}
            />
          )}

          {screen === 'guest-info' && (
            <GuestInfoScreen
              settings={settings}
              config={settings.guestInfo ?? DEFAULT_BOOTH_SETTINGS.guestInfo}
              initialData={guestInfo}
              onBack={resetToIdle}
              onContinue={(data) => {
                setGuestInfo(data)
                proceedAfterGuestInfo(kioskFrames)
              }}
            />
          )}

          {screen === 'payment' && (
            <PaymentScreen
              settings={settings}
              initialCopies={copies}
              overrideBasePrice={
                frameFirstFlow ? (selectedFrame?.price ?? null) : null
              }
              selectedFrameName={
                frameFirstFlow ? (selectedFrame?.name ?? null) : null
              }
              onBack={() => {
                if (frameFirstFlow && !skippedFrameSelect) {
                  setScreen('frame-select')
                } else if (shouldShowGuestInfo) {
                  setScreen('guest-info')
                } else {
                  resetToIdle()
                }
              }}
              onApproved={(chosenCopies, receipt) => {
                setCopies(chosenCopies)
                setPaymentReceipt(receipt)
                setScreen(frameFirstFlow ? 'capture' : 'frame-select')
              }}
            />
          )}

          {screen === 'frame-select' && (
            <FrameSelectionScreen
              settings={settings}
              frames={kioskFrames}
              selectedFrameId={selectedFrame?.id ?? null}
              copies={copies}
              onBack={() => {
                if (!frameFirstFlow && settings.mode === 'self-service') {
                  setScreen('payment')
                } else if (shouldShowGuestInfo) {
                  setScreen('guest-info')
                } else {
                  resetToIdle()
                }
              }}
              onSelectFrame={(frame) => {
                setSelectedFrame(frame)
                setSlotEdits(null)
                setRetakeShotIndex(null)
                const isPaidFrame =
                  typeof frame.price === 'number' && frame.price > 0
                if (
                  frameFirstFlow &&
                  (isPaidFrame || settings.mode === 'self-service')
                ) {
                  setScreen('payment')
                } else {
                  setScreen('capture')
                }
              }}
            />
          )}

          {screen === 'capture' && selectedFrame && (
            <CaptureScreen
              settings={settings}
              sessionId={sessionId}
              eventId={sessionEventId}
              frame={selectedFrame}
              initialFilter={selectedFilter}
              retakeShotIndex={retakeShotIndex}
              existingCaptures={captures}
              existingLiveClips={liveClips}
              onBack={() => {
                if (retakeShotIndex !== null) {
                  // Cancel selective retake without spending retake quota
                  setRetakeShotIndex(null)
                  setScreen('review')
                } else if (skippedFrameSelect) {
                  if (shouldShowGuestInfo) {
                    setScreen('guest-info')
                  } else {
                    resetToIdle()
                  }
                } else {
                  setScreen('frame-select')
                }
              }}
              onComplete={(takenShots, chosenFilter, takenClips) => {
                setCaptures(takenShots)
                setLiveClips(takenClips)
                setSelectedFilter(chosenFilter)
                if (retakeShotIndex !== null) {
                  const replacedIdx = retakeShotIndex
                  setRetakesUsed((r) => r + 1)
                  setRetakeShotIndex(null)
                  // Reset pan/zoom ONLY on slots showing the newly retaken photo
                  setSlotEdits((prev) =>
                    prev
                      ? prev.map((e) =>
                          e.photoIndex === replacedIdx
                            ? { ...e, panX: 0, panY: 0, zoom: 1 }
                            : e
                        )
                      : null
                  )
                } else {
                  setSlotEdits(null)
                }
                setScreen('review')
              }}
            />
          )}

          {screen === 'review' && selectedFrame && (
            <ReviewScreen
              settings={settings}
              sessionId={sessionId}
              eventId={sessionEventId}
              frame={selectedFrame}
              captures={captures}
              liveClips={liveClips}
              initialFilter={selectedFilter}
              initialSlotEdits={slotEdits}
              copies={copies}
              onChangeCopies={setCopies}
              retakesUsed={retakesUsed}
              onRetakeShot={(photoIdx, currentEdits, currentFilter) => {
                setSlotEdits(currentEdits)
                setSelectedFilter(currentFilter)
                setRetakeShotIndex(photoIdx)
                setScreen('capture')
              }}
              onConfirmPrint={(
                result,
                filter,
                finalEdits,
                savedLive,
                addOn
              ) => {
                setSlotEdits(finalEdits)
                setCompositeResult(result)
                setLiveVideo(savedLive ?? null)
                setReviewAddOn(addOn ?? null)
                setSelectedFilter(filter)
                setScreen('printing')
              }}
            />
          )}

          {screen === 'printing' && selectedFrame && compositeResult && (
            <PrintingScreen
              settings={settings}
              sessionId={sessionId}
              eventId={sessionEventId}
              eventName={sessionEventName}
              guestInfo={guestInfo}
              paymentInfo={
                paymentReceipt || (reviewAddOn && reviewAddOn.addOnAmount > 0)
                  ? ({
                      paidVia: paymentReceipt?.paidVia ?? 'qris',
                      baseCopies: paymentReceipt?.baseCopies ?? copies,
                      unitPrice: paymentReceipt?.unitPrice ?? 0,
                      voucherCode: paymentReceipt?.voucherCode ?? null,
                      discountAmount: paymentReceipt?.discountAmount ?? 0,
                      baseFinalAmount: paymentReceipt?.finalAmount ?? 0,
                      addOnCopies: reviewAddOn?.extraCopiesCount ?? 0,
                      addOnUnitPrice: reviewAddOn?.extraCopyPrice ?? 0,
                      addOnAmount: reviewAddOn?.addOnAmount ?? 0
                    } satisfies PrintJobPaymentInfo)
                  : null
              }
              qrUrl={qrUrl}
              frame={selectedFrame}
              compositeResult={compositeResult}
              liveVideoPath={liveVideo?.filePath ?? null}
              liveVideoUrl={liveVideo?.mediaUrl ?? null}
              filter={selectedFilter}
              copies={copies}
              onDone={resetToIdle}
            />
          )}
        </div>
      </BrandingProvider>

      {showPinModal && (
        <PinModal
          onClose={() => setShowPinModal(false)}
          onVerified={() => {
            setShowPinModal(false)
            refreshAll().catch(() => {})
            setShowOperatorModal(true)
          }}
        />
      )}

      {showOperatorModal && (
        <OperatorModal
          settings={settings}
          frames={regularFrames}
          events={events}
          onUpdateSettings={handleUpdateSettings}
          onRefreshAll={refreshAll}
          onClose={() => setShowOperatorModal(false)}
        />
      )}
    </div>
  )
}

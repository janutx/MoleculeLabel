import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface PwaLifecycleState {
  swSupported: boolean;
  swActive: boolean;
  offlineReady: boolean;
  offlineReadyNoticeVisible: boolean;
  needRefresh: boolean;
  updateDismissed: boolean;
  isUpdating: boolean;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  dismissOfflineReadyNotice: () => void;
}

export function usePwaLifecycle(): PwaLifecycleState {
  const swSupported =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  const [swActive, setSwActive] = useState<boolean>(() =>
    swSupported ? Boolean(navigator.serviceWorker.controller) : false,
  );
  const [offlineReady, setOfflineReady] = useState(false);
  const [offlineReadyNoticeVisible, setOfflineReadyNoticeVisible] =
    useState(false);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(
    null,
  );

  useEffect(() => {
    if (!swSupported) return;

    let active = true;

    const syncControllerState = () => {
      if (!active) return;
      if (navigator.serviceWorker.controller) {
        setSwActive(true);
      }
    };

    navigator.serviceWorker.addEventListener(
      'controllerchange',
      syncControllerState,
    );

    navigator.serviceWorker.ready
      .then((registration) => {
        if (!active) return;
        if (registration.active) {
          setSwActive(true);
        }
        if (registration.waiting) {
          setNeedRefresh(true);
          setUpdateDismissed(false);
        }
      })
      .catch(() => {
        // Non-fatal in environments where SW is blocked
      });

    const updateSW = registerSW({
      immediate: true,
      onOfflineReady() {
        if (!active) return;
        setSwActive(true);
        setOfflineReady(true);
        setOfflineReadyNoticeVisible(true);
      },
      onNeedRefresh() {
        if (!active) return;
        setNeedRefresh(true);
        setUpdateDismissed(false);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!active || !registration) return;
        if (registration.active) {
          setSwActive(true);
        }
        if (registration.waiting) {
          setNeedRefresh(true);
          setUpdateDismissed(false);
        }
      },
      onRegisterError() {
        // Handled silently so app stays functional without SW
      },
    });

    updateSwRef.current = updateSW;

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        syncControllerState,
      );
    };
  }, [swSupported]);

  const applyUpdate = useCallback(async () => {
    if (!updateSwRef.current || isUpdating) return;
    setIsUpdating(true);
    try {
      await updateSwRef.current(true);
    } finally {
      setIsUpdating(false);
    }
  }, [isUpdating]);

  const dismissUpdate = useCallback(() => {
    setUpdateDismissed(true);
  }, []);

  const dismissOfflineReadyNotice = useCallback(() => {
    setOfflineReadyNoticeVisible(false);
  }, []);

  return {
    swSupported,
    swActive,
    offlineReady,
    offlineReadyNoticeVisible,
    needRefresh,
    updateDismissed,
    isUpdating,
    applyUpdate,
    dismissUpdate,
    dismissOfflineReadyNotice,
  };
}

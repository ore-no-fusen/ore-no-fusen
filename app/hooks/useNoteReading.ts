'use client';
import { useEffect, useRef, type RefObject } from 'react';
import { trackEvent } from '../utils/analytics';
import { countMemberFeature } from '../utils/memberUsageQueue';

// Evidence of intentional foreground viewing, not proof of comprehension.
// Startup, restore, focus alone, hover and synthetic events never start a timer.
export function useNoteReading(contentRef: RefObject<HTMLElement | null>, noteKey: string, enabled: boolean) {
  const recordedDay = useRef('');
  const locallyRecordedDay = useRef('');
  useEffect(() => {
    if (!enabled || !noteKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sharing = () => (window as Window & {__FUSEN_ANALYTICS_GRANTED__?:boolean}).__FUSEN_ANALYTICS_GRANTED__ === true;
    const eligible = () => document.visibilityState === 'visible' && document.hasFocus()
      && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
    const cancel = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const start = (event: Event) => {
      if (!event.isTrusted || !(event.target instanceof Node) || !contentRef.current?.contains(event.target) || !eligible()) return;
      const day = new Date().toISOString().slice(0, 10);
      if (timer !== undefined || (locallyRecordedDay.current === day && (!sharing() || recordedDay.current === day))) return;
      const sharingAtStart = sharing();
      timer = setTimeout(() => {
        timer = undefined;
        if (!eligible()) return;
        const day = new Date().toISOString().slice(0,10);
        if (sharingAtStart && sharing() && recordedDay.current !== day) {
          recordedDay.current = day;
          if (locallyRecordedDay.current === day) countMemberFeature('note_read', 'weekly');
          else trackEvent('feature_used', {feature_name:'note_read'});
        } else if (locallyRecordedDay.current !== day) {
          countMemberFeature('note_read', 'local');
        }
        locallyRecordedDay.current = day;
      }, 5000);
    };
    document.addEventListener('pointerdown', start, true);
    document.addEventListener('keydown', start, true);
    document.addEventListener('visibilitychange', cancel);
    window.addEventListener('blur', cancel);
    return () => {
      cancel(); document.removeEventListener('pointerdown', start, true);
      document.removeEventListener('keydown', start, true);
      document.removeEventListener('visibilitychange', cancel); window.removeEventListener('blur', cancel);
    };
  }, [contentRef, noteKey, enabled]);
}

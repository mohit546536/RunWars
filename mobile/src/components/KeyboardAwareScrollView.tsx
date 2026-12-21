import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  KeyboardEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  ScrollViewProps,
  StyleSheet,
  TextInput,
} from 'react-native';

interface KeyboardScrollContextValue {
  notifyInputFocus: () => void;
}

const KeyboardScrollContext = createContext<KeyboardScrollContextValue>({
  notifyInputFocus: () => {},
});

export function useKeyboardAwareScroll(): KeyboardScrollContextValue {
  return useContext(KeyboardScrollContext);
}

/**
 * Computes how much bottom padding a ScrollView needs so fields and primary actions
 * stay scrollable above the active keyboard without double-counting adjustResize.
 */
export function computeKeyboardOverlapPadding(
  scrollBottomScreenY: number,
  keyboardTopScreenY: number
): number {
  if (
    !Number.isFinite(scrollBottomScreenY) ||
    !Number.isFinite(keyboardTopScreenY) ||
    keyboardTopScreenY <= 0
  ) {
    return 0;
  }
  return Math.max(0, Math.round(scrollBottomScreenY - keyboardTopScreenY));
}

/**
 * Computes the target vertical scroll offset required to bring a focused input
 * completely into the visible viewport above the keyboard with breathing room.
 */
export function computeScrollOffsetForFocusedInput(params: {
  inputTopY: number;
  inputHeight: number;
  scrollTopY: number;
  scrollHeight: number;
  keyboardTopY: number;
  currentScrollY: number;
  margin?: number;
}): number | null {
  const margin = params.margin ?? 24;
  const visibleTop = params.scrollTopY + 12;
  const visibleBottom =
    params.keyboardTopY > 0
      ? Math.min(params.scrollTopY + params.scrollHeight, params.keyboardTopY) - margin
      : params.scrollTopY + params.scrollHeight - margin;
  const inputBottom = params.inputTopY + params.inputHeight;

  if (inputBottom > visibleBottom) {
    return Math.max(0, params.currentScrollY + (inputBottom - visibleBottom));
  }
  if (params.inputTopY < visibleTop) {
    return Math.max(0, params.currentScrollY - (visibleTop - params.inputTopY));
  }
  return null;
}

interface KeyboardAwareScrollViewProps extends ScrollViewProps {
  children: React.ReactNode;
  extraBottomMargin?: number;
}

export const KeyboardAwareScrollView: React.FC<KeyboardAwareScrollViewProps> = ({
  children,
  contentContainerStyle,
  onScroll,
  extraBottomMargin = 24,
  ...rest
}) => {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const currentScrollYRef = useRef(0);
  const keyboardTopYRef = useRef(0);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keyboardPadding, setKeyboardPadding] = useState(0);

  const clearFocusTimer = useCallback(() => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  }, []);

  const scrollFocusedInputIntoView = useCallback(
    (explicitKeyboardTopY?: number) => {
      const scrollNode = scrollRef.current;
      const focusedInput = (TextInput as any)?.State?.currentlyFocusedInput?.();
      if (!scrollNode || !focusedInput || typeof focusedInput.measureInWindow !== 'function') {
        return;
      }

      const activeKeyboardTopY = explicitKeyboardTopY ?? keyboardTopYRef.current;
      if (typeof (scrollNode as any).measureInWindow !== 'function') return;

      (scrollNode as any).measureInWindow(
        (_sx: number, scrollTopY: number, _sw: number, scrollHeight: number) => {
          if (!Number.isFinite(scrollHeight) || scrollHeight <= 0) return;

          if (Platform.OS === 'android' && activeKeyboardTopY > 0) {
            const overlap = computeKeyboardOverlapPadding(
              scrollTopY + scrollHeight,
              activeKeyboardTopY
            );
            setKeyboardPadding(overlap);
          }

          focusedInput.measureInWindow(
            (_ix: number, inputTopY: number, _iw: number, inputHeight: number) => {
              const targetY = computeScrollOffsetForFocusedInput({
                inputTopY,
                inputHeight,
                scrollTopY,
                scrollHeight,
                keyboardTopY: activeKeyboardTopY,
                currentScrollY: currentScrollYRef.current,
                margin: extraBottomMargin,
              });
              if (targetY !== null) {
                scrollRef.current?.scrollTo({ y: targetY, animated: true });
              }
            }
          );
        }
      );
    },
    [extraBottomMargin]
  );

  const scheduleScrollToFocused = useCallback(
    (delayMs = 90, explicitKeyboardTopY?: number) => {
      clearFocusTimer();
      focusTimerRef.current = setTimeout(() => {
        scrollFocusedInputIntoView(explicitKeyboardTopY);
      }, delayMs);
    },
    [clearFocusTimer, scrollFocusedInputIntoView]
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onKeyboardShow = (event: KeyboardEvent) => {
      const screenY = event?.endCoordinates?.screenY ?? 0;
      const height = event?.endCoordinates?.height ?? 0;
      keyboardTopYRef.current = screenY;

      if (Platform.OS === 'android') {
        const scrollNode = scrollRef.current;
        if (scrollNode && typeof (scrollNode as any).measureInWindow === 'function' && screenY > 0) {
          (scrollNode as any).measureInWindow(
            (_sx: number, scrollTopY: number, _sw: number, scrollHeight: number) => {
              const overlap = computeKeyboardOverlapPadding(scrollTopY + scrollHeight, screenY);
              setKeyboardPadding(overlap);
              scheduleScrollToFocused(50, screenY);
            }
          );
        } else {
          setKeyboardPadding(Math.max(0, Math.round(height)));
          scheduleScrollToFocused(50, screenY);
        }
      } else {
        scheduleScrollToFocused(40, screenY);
      }
    };

    const onKeyboardHide = () => {
      clearFocusTimer();
      keyboardTopYRef.current = 0;
      setKeyboardPadding(0);
    };

    const showSub = Keyboard.addListener(showEvent, onKeyboardShow);
    const hideSub = Keyboard.addListener(hideEvent, onKeyboardHide);

    return () => {
      clearFocusTimer();
      showSub.remove();
      hideSub.remove();
    };
  }, [clearFocusTimer, scheduleScrollToFocused]);

  const notifyInputFocus = useCallback(() => {
    // Handles switching focus between inputs while keyboard is already visible
    if (keyboardTopYRef.current > 0) {
      scheduleScrollToFocused(80);
    } else {
      scheduleScrollToFocused(180);
    }
  }, [scheduleScrollToFocused]);

  const contextValue = useMemo(
    () => ({ notifyInputFocus }),
    [notifyInputFocus]
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      currentScrollYRef.current = event.nativeEvent.contentOffset.y;
      onScroll?.(event);
    },
    [onScroll]
  );

  const flattenedStyle = StyleSheet.flatten(contentContainerStyle) || {};
  const basePaddingBottom =
    typeof flattenedStyle.paddingBottom === 'number'
      ? flattenedStyle.paddingBottom
      : typeof flattenedStyle.paddingVertical === 'number'
        ? flattenedStyle.paddingVertical
        : 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <KeyboardScrollContext.Provider value={contextValue}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            contentContainerStyle,
            Platform.OS === 'android' && keyboardPadding > 0
              ? { paddingBottom: basePaddingBottom + keyboardPadding + extraBottomMargin }
              : null,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={handleScroll}
          {...rest}
        >
          {children}
        </ScrollView>
      </KeyboardScrollContext.Provider>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});

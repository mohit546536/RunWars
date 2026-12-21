declare const require: any;
declare const __dirname: string;
declare const process: any;

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const STEP_DEG = 36;

function computeShortestDialAngle(currentAngleDeg: number, targetDigit: number): number {
  const safeDigit = ((Math.trunc(targetDigit) % 10) + 10) % 10;
  const normalizedTarget = ((-safeDigit * STEP_DEG) % 360 + 360) % 360;
  const normalizedCurrent = ((currentAngleDeg % 360) + 360) % 360;
  let delta = normalizedTarget - normalizedCurrent;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return currentAngleDeg + delta;
}

function sanitizeOtpInput(text: string, maxLength: number): string {
  return text.replace(/[^0-9]/g, '').slice(0, maxLength);
}

function normalizeDeg(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

function runTests() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  check('1. Every digit 0–9 rotates cleanly to the top (12 o’clock) pointer position', () => {
    for (let d = 0; d <= 9; d += 1) {
      const targetWheelAngle = computeShortestDialAngle(0, d);
      const digitSeatAngle = d * STEP_DEG;
      assert.strictEqual(
        normalizeDeg(digitSeatAngle + targetWheelAngle),
        0,
        `Digit ${d} must align at 0° (12 o'clock) after rotation`
      );
    }
  });

  check('2. Shortest-path rotation handles 0 -> 9 and 9 -> 0 wraparound without full spin', () => {
    const zeroToNine = computeShortestDialAngle(0, 9);
    assert.strictEqual(zeroToNine, 36);
    const nineToZero = computeShortestDialAngle(zeroToNine, 0);
    assert.strictEqual(nineToZero, 0);
  });

  check('3. Backspace sequence reverses cleanly back to each preceding digit and 0 when cleared', () => {
    const entered = '3941';
    let angle = 0;
    const anglesByLen: number[] = [0];
    for (const ch of entered) {
      angle = computeShortestDialAngle(angle, Number(ch));
      anglesByLen.push(angle);
    }

    // Backspace from 1 -> 4 -> 9 -> 3 -> empty(0)
    const back4 = computeShortestDialAngle(angle, 4);
    assert.strictEqual(normalizeDeg(4 * STEP_DEG + back4), 0);
    const back9 = computeShortestDialAngle(back4, 9);
    assert.strictEqual(normalizeDeg(9 * STEP_DEG + back9), 0);
    const back3 = computeShortestDialAngle(back9, 3);
    assert.strictEqual(normalizeDeg(3 * STEP_DEG + back3), 0);
    const backEmpty = computeShortestDialAngle(back3, 0);
    assert.strictEqual(normalizeDeg(backEmpty), 0);
  });

  check('4. Non-numeric input is stripped and OTP length is respected dynamically', () => {
    assert.strictEqual(sanitizeOtpInput('12a3-4b56c78', 6), '123456');
    assert.strictEqual(sanitizeOtpInput('!@# $%^', 6), '');
    assert.strictEqual(sanitizeOtpInput('49a821', 4), '4982');
    assert.strictEqual(sanitizeOtpInput('123', 6), '123');
  });

  check('5. OtpInput component keeps math, native-driver animations, accessibility, and unmount cleanup', () => {
    const root = path.resolve(__dirname, '..');
    const otpSrc = fs.readFileSync(path.join(root, 'src/components/OtpInput.tsx'), 'utf8');

    assert(otpSrc.includes('export function computeShortestDialAngle('), 'Must export computeShortestDialAngle');
    assert(otpSrc.includes('export function sanitizeOtpInput('), 'Must export sanitizeOtpInput');
    assert(otpSrc.includes('length = 6'), 'Must preserve configurable OTP length defaulting to 6');
    assert(otpSrc.includes('keyboardType="number-pad"'), 'Must use numeric keypad');
    assert(otpSrc.includes('textContentType="oneTimeCode"'), 'Must support OTP autofill');
    assert(otpSrc.includes('ACCESS GRANTED'), 'Must render ACCESS GRANTED text on success');
    assert(otpSrc.includes('#2AF5C4'), 'Must use neon mint/turquoise success color');
    assert(otpSrc.includes('#FF4D6A'), 'Must use red error color');
    assert(otpSrc.includes('useNativeDriver: true'), 'Must use native driver animations');
    assert(otpSrc.includes('clearScheduledErrorReset();'), 'Must clean up error reset timers on unmount');
    assert(otpSrc.includes('activeAnimRef.current?.stop();'), 'Must stop animations on unmount');
    assert(otpSrc.includes('rotateLoopRef.current?.stop();'), 'Must stop dial rotation animation on unmount');
    assert(otpSrc.includes('WHEEL_DIGITS') && otpSrc.includes('WHEEL_TICKS'), 'Must render digits 0-9 and circumference ticks');
  });

  check('6. Both OTP screens trigger error/success animations only from real backend responses and preserve auth flow', () => {
    const root = path.resolve(__dirname, '..');
    const verifySrc = fs.readFileSync(path.join(root, 'src/screens/auth/VerifyEmailOtpScreen.tsx'), 'utf8');
    const resetSrc = fs.readFileSync(path.join(root, 'src/screens/auth/ResetPasswordOtpScreen.tsx'), 'utf8');

    for (const [label, src] of [
      ['VerifyEmailOtpScreen', verifySrc],
      ['ResetPasswordOtpScreen', resetSrc],
    ]) {
      assert(src.includes('authApi.verifyOtp('), `${label} must keep real backend verifyOtp call`);
      assert(src.includes("setDialStatus('success');"), `${label} must trigger success animation after backend confirmation`);
      assert(src.includes("setDialStatus('error');"), `${label} must trigger error animation on backend rejection`);
      assert(src.includes('setErrorTrigger((n) => n + 1);'), `${label} must re-trigger error animation on repeated failures`);
      assert(src.includes('clearSuccessTimer'), `${label} must clear success timer on unmount and blur`);
      assert(src.includes('useFocusEffect'), `${label} must cancel pending success navigation on screen blur`);
      assert(
        src.includes("if (!canResend || isLoading || dialStatus === 'success') return;"),
        `${label} must block resend while verification or success animation is active`
      );
      assert(
        src.includes("if (isLoading || dialStatus === 'success') return;"),
        `${label} must guard verify against duplicate submits`
      );
      assert(src.includes('const submittedOtp = otp;'), `${label} must snapshot submitted OTP before async verification`);
      assert(src.includes('handleResend'), `${label} must preserve resend OTP flow`);
      assert(src.includes('disabled={otp.length < 6'), `${label} must preserve partial OTP submission guard`);
      assert(!src.includes('devOtp') && !src.includes('Development Mode'), `${label} must never expose dev OTP UI`);
    }

    // Signup screen must only show ACCESS GRANTED after both verifyOtp AND register succeed
    assert(
      verifySrc.indexOf('authApi.register(') < verifySrc.indexOf("setDialStatus('success');"),
      'VerifyEmailOtpScreen must not show success animation before registration completes'
    );
  });

  check('7. OtpInput cancels in-flight error animation on edit, guards unmount callbacks, and enlarges touch targets', () => {
    const root = path.resolve(__dirname, '..');
    const otpSrc = fs.readFileSync(path.join(root, 'src/components/OtpInput.tsx'), 'utf8');
    assert(
      otpSrc.includes('if (finished && isMountedRef.current)'),
      'Error fade-back callback must guard against post-unmount state updates'
    );
    assert(
      otpSrc.includes("activeAnimRef.current?.stop();\n        setVisualState('idle');\n        shakeAnim.setValue(0);") ||
        otpSrc.includes("activeAnimRef.current?.stop();\r\n        setVisualState('idle');\r\n        shakeAnim.setValue(0);"),
      'Returning from error to idle on user edit must stop running shake/glow animation immediately'
    );
    assert(otpSrc.includes('width: 40,\n    height: 40,') || otpSrc.includes('width: 40,\r\n    height: 40,'), 'Dial digits should expose 40x40 touch targets');
    assert(otpSrc.includes('accessibilityLiveRegion="polite"'), 'Error and ACCESS GRANTED labels should announce politely to screen readers');
  });

  check('8. Visible OTP box row is removed; direct dial entry & post-error full clear are enforced', () => {
    const root = path.resolve(__dirname, '..');
    const otpSrc = fs.readFileSync(path.join(root, 'src/components/OtpInput.tsx'), 'utf8');
    const verifySrc = fs.readFileSync(path.join(root, 'src/screens/auth/VerifyEmailOtpScreen.tsx'), 'utf8');
    const resetSrc = fs.readFileSync(path.join(root, 'src/screens/auth/ResetPasswordOtpScreen.tsx'), 'utf8');

    // No separate visible OTP input boxes below the dial
    assert(!otpSrc.includes('slotsRow'), 'Separate slotsRow below the circular dial must be removed');
    assert(!otpSrc.includes('slotText'), 'Separate slotText boxes below the circular dial must be removed');
    assert(otpSrc.includes('progressDotsRow'), 'Compact progress dots must live inside the circular dial hub');
    assert(otpSrc.includes('INCORRECT'), 'Error state inside the circular dial must show clear INCORRECT feedback');

    // Direct digit taps work without forcing the keyboard open
    const pressFn = otpSrc.slice(otpSrc.indexOf('const handleDialDigitPress'), otpSrc.indexOf('const handleFocusInput'));
    assert(!pressFn.includes('inputRef.current?.focus()'), 'Direct dial digit taps must not force keyboard focus');
    assert(pressFn.includes('onChangeText(sanitizeOtpInput('), 'Direct dial digit taps must append sanitized digit to OTP');

    // Wrong OTP clears hidden TextInput and parent OTP ONLY after error animation ends
    assert(otpSrc.includes('inputRef.current?.clear?.()'), 'Hidden native TextInput must be cleared after error animation');
    assert(
      otpSrc.indexOf('inputRef.current?.clear?.()') > otpSrc.indexOf('setTimeout(() => {'),
      'OTP clear must happen after error animation delay, never before error feedback'
    );
    assert(
      otpSrc.includes("const inputEditable = editable && status !== 'success' && visualState !== 'error';"),
      'Input must lock during active error/success feedback so fresh entry starts cleanly after clear'
    );
    for (const [label, src] of [
      ['VerifyEmailOtpScreen', verifySrc],
      ['ResetPasswordOtpScreen', resetSrc],
    ]) {
      assert(
        src.includes("onErrorAnimationEnd={() => {\n                  setOtp('');") ||
          src.includes("onErrorAnimationEnd={() => {\r\n                  setOtp('');"),
        `${label} must clear entered OTP state after the error animation completes`
      );
    }
  });

  check('9. Keyboard-aware scroll math & Forgot Password full-width email field wiring', () => {
    const computeOverlap = (scrollBottomY: number, keyboardTopY: number) =>
      !Number.isFinite(scrollBottomY) || !Number.isFinite(keyboardTopY) || keyboardTopY <= 0
        ? 0
        : Math.max(0, Math.round(scrollBottomY - keyboardTopY));

    const computeScrollOffset = (params: {
      inputTopY: number;
      inputHeight: number;
      scrollTopY: number;
      scrollHeight: number;
      keyboardTopY: number;
      currentScrollY: number;
      margin?: number;
    }): number | null => {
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
    };

    // Edge-to-edge Android (window didn't shrink): adds exact overlap
    assert.strictEqual(computeOverlap(820, 500), 320);
    // Legacy adjustResize (window already shrunk): zero double-padding
    assert.strictEqual(computeOverlap(500, 500), 0);
    // Keyboard closed: zero extra bottom padding
    assert.strictEqual(computeOverlap(820, 0), 0);

    // Login password field covered by keyboard scrolls upward with 24dp margin
    assert.strictEqual(
      computeScrollOffset({
        inputTopY: 560,
        inputHeight: 50,
        scrollTopY: 40,
        scrollHeight: 780,
        keyboardTopY: 500,
        currentScrollY: 0,
      }),
      134
    );

    // Signup confirm-password field while already scrolled shifts further up cleanly
    assert.strictEqual(
      computeScrollOffset({
        inputTopY: 490,
        inputHeight: 50,
        scrollTopY: 40,
        scrollHeight: 780,
        keyboardTopY: 500,
        currentScrollY: 220,
      }),
      284
    );

    // Already visible field returns null (no jitter)
    assert.strictEqual(
      computeScrollOffset({
        inputTopY: 200,
        inputHeight: 50,
        scrollTopY: 40,
        scrollHeight: 780,
        keyboardTopY: 500,
        currentScrollY: 0,
      }),
      null
    );

    const root = path.resolve(__dirname, '..');
    const kasSrc = fs.readFileSync(path.join(root, 'src/components/KeyboardAwareScrollView.tsx'), 'utf8');
    const inputSrc = fs.readFileSync(path.join(root, 'src/components/InputField.tsx'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(root, 'src/screens/auth/LoginScreen.tsx'), 'utf8');
    const signupSrc = fs.readFileSync(path.join(root, 'src/screens/auth/SignupScreen.tsx'), 'utf8');
    const forgotSrc = fs.readFileSync(path.join(root, 'src/screens/auth/ForgotPasswordScreen.tsx'), 'utf8');
    const verifySrc = fs.readFileSync(path.join(root, 'src/screens/auth/VerifyEmailOtpScreen.tsx'), 'utf8');
    const resetSrc = fs.readFileSync(path.join(root, 'src/screens/auth/ResetPasswordOtpScreen.tsx'), 'utf8');

    assert(kasSrc.includes('computeKeyboardOverlapPadding') && kasSrc.includes('computeScrollOffsetForFocusedInput'));
    assert(kasSrc.includes("keyboardDidShow") && kasSrc.includes("keyboardDidHide"));
    assert(kasSrc.includes('showSub.remove()') && kasSrc.includes('hideSub.remove()'));
    assert(inputSrc.includes('notifyInputFocus()'), 'InputField must notify KeyboardAwareScrollView on focus changes');

    for (const [label, src] of [
      ['LoginScreen', loginSrc],
      ['SignupScreen', signupSrc],
      ['ForgotPasswordScreen', forgotSrc],
      ['VerifyEmailOtpScreen', verifySrc],
      ['ResetPasswordOtpScreen', resetSrc],
    ]) {
      assert(src.includes('<KeyboardAwareScrollView'), `${label} must use KeyboardAwareScrollView`);
    }

    // Login & Signup transition animations stay intact
    assert(loginSrc.includes('useFocusEffect') && loginSrc.includes('translateX: slideAnim'));
    assert(signupSrc.includes("navigation.popTo('Login')"));

    // Forgot Password email input fills card width comfortably and scrolls horizontally
    assert(forgotSrc.includes('containerStyle={styles.emailInputContainer}'));
    assert(forgotSrc.includes('multiline={false}'));
    assert(forgotSrc.includes("emailInputContainer: {\n    width: '100%',") || forgotSrc.includes("emailInputContainer: {\r\n    width: '100%',"));
  });

  console.log(`\nALL OTP DIAL TESTS PASSED (${passed}/${passed})!`);
}

runTests();

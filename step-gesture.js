// One held Step gesture owns repeat cadence and one semantic transaction.
// DOM sources provide a current Step selection; Session/app code owns its effect.

export const DEFAULT_STEP_GESTURE_TIMING = Object.freeze({
  initialDelayMs: 250,
  repeatMs: 100,
  tapSettleMs: 240
});

function positiveDelay(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function createStepGestureController({
  perform,
  finish = () => {},
  onActiveChange = () => {},
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  cancelScheduled = timer => globalThis.clearTimeout(timer),
  initialDelayMs = DEFAULT_STEP_GESTURE_TIMING.initialDelayMs,
  repeatMs = DEFAULT_STEP_GESTURE_TIMING.repeatMs
} = {}) {
  if (typeof perform !== "function") {
    throw new TypeError("A Step gesture requires a perform callback.");
  }

  const timing = {
    initialDelayMs: positiveDelay(
      initialDelayMs,
      DEFAULT_STEP_GESTURE_TIMING.initialDelayMs
    ),
    repeatMs: positiveDelay(repeatMs, DEFAULT_STEP_GESTURE_TIMING.repeatMs)
  };
  let active = null;

  function clearTimer(token) {
    if (token?.timer !== null && token?.timer !== undefined) {
      cancelScheduled(token.timer);
      token.timer = null;
    }
  }

  function resolve(token) {
    const selection = token.resolveStep?.();
    if (
      !selection
      || !["backward", "forward"].includes(selection.direction)
      || !(Number.isFinite(Number(selection.distance)) && Number(selection.distance) > 0)
    ) return null;
    return {
      ...selection,
      distance: Number(selection.distance)
    };
  }

  function scheduleRepeat(token, delay) {
    token.timer = schedule(() => {
      if (active !== token) return;
      // Count from one onset to the next. Resolving, moving and drawing
      // a dense Guide must not add their cost to every repeat interval.
      scheduleRepeat(token, timing.repeatMs);
      const selection = resolve(token);
      const moved = selection ? perform(selection, { repeated: true }) !== false : false;
      if (!moved) {
        clearTimer(token);
        return;
      }
      token.repeats += 1;
      token.lastSelection = selection;
    }, delay);
  }

  function end(id = active?.id, options = {}) {
    const token = active;
    if (!token || token.id !== id) return false;
    clearTimer(token);
    active = null;
    onActiveChange({
      active: false,
      id: token.id,
      selection: token.lastSelection,
      repeats: token.repeats
    });
    if (options.finalize !== false) {
      finish({
        id: token.id,
        selection: token.lastSelection,
        repeats: token.repeats,
        observe: options.observe !== false,
        effect: options.effect !== false,
        defer: options.defer === true
      });
    }
    return true;
  }

  function begin(id, resolveStep, held = false) {
    if (!id || typeof resolveStep !== "function") return false;
    if (active?.id === id) return false;
    // Rolling onto the next key replaces the repeat timer. Keep the
    // transaction open just as if release came a millisecond earlier.
    if (active) end(active.id, { observe: false, effect: false, defer: true });

    const token = {
      id,
      resolveStep,
      lastSelection: null,
      repeats: 0,
      timer: null
    };
    const selection = resolve(token);
    if (!selection) return false;

    // Do not publish the token until the initial Step succeeds. The Step path
    // may settle another action, which is allowed to cancel an older gesture.
    scheduleRepeat(token, held ? timing.repeatMs : timing.initialDelayMs);
    if (perform(selection, { repeated: false }) === false) {
      clearTimer(token);
      return false;
    }

    token.lastSelection = selection;
    active = token;
    onActiveChange({
      active: true,
      id: token.id,
      selection,
      repeats: 0
    });
    return true;
  }

  return {
    begin,
    end,
    cancel(options = {}) {
      return end(active?.id, options);
    },
    isActive(id = null) {
      return Boolean(active && (id === null || active.id === id));
    },
    snapshot() {
      return active
        ? {
            id: active.id,
            selection: active.lastSelection,
            repeats: active.repeats
          }
        : null;
    }
  };
}

// Repeating controls can also be the starting point of a swipe. A touch
// earns its first action on release or on a stationary hold, whichever is
// earlier. Capture the release before the normal bubbling end listener.
export function beginPress(event, start) {
  if (event.isPrimary === false) return;
  event.preventDefault?.();
  if (event.pointerType !== "touch") return start();
  const listeners = new AbortController();
  const options = { signal: listeners.signal, capture: true };
  const timer = setTimeout(() => activate(true), DEFAULT_STEP_GESTURE_TIMING.initialDelayMs);
  function cancel() {
    clearTimeout(timer);
    listeners.abort();
  }
  function activate(held = false) {
    cancel();
    start(held);
  }
  document.addEventListener("pointerup", up => {
    if (up.pointerId === event.pointerId) activate();
  }, options);
  document.addEventListener("pointermove", move => {
    if (move.pointerId === event.pointerId
      && Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) > 8) cancel();
  }, options);
  document.addEventListener("pointercancel", cancel, options);
  document.addEventListener("keydown", cancel, options);
  document.addEventListener("visibilitychange", cancel, options);
  window.addEventListener("blur", cancel, options);
}

export function bindStepPress(element, {
  id,
  controller,
  resolveStep,
  tap,
  keyboardActivation = false
} = {}) {
  if (!element?.addEventListener || !controller || typeof resolveStep !== "function") {
    return () => {};
  }

  let pointerId = null;
  let keyboardKey = null;
  let suppressPointerClick = false;
  const eventRoot = element.ownerDocument || globalThis.document;

  const unavailable = () => Boolean(
    element.disabled
    || element.getAttribute?.("aria-disabled") === "true"
  );

  const finishPointer = (event, observe) => {
    if (
      pointerId === null
      || (
        Number.isFinite(event?.pointerId)
        && Number.isFinite(pointerId)
        && event.pointerId !== pointerId
      )
    ) return false;
    const releasedPointer = pointerId;
    pointerId = null;
    controller.end(id, { observe, defer: observe });
    element.classList?.remove?.("is-step-held");
    if (element.hasPointerCapture?.(releasedPointer)) {
      element.releasePointerCapture?.(releasedPointer);
    }
    return true;
  };

  const onPointerDown = event => {
    if (event.button !== undefined && event.button !== 0) return;
    // A press owns its trailing physical click even if it hit a boundary
    // or traversed a single Pin. Keyboard and assistive clicks stay free.
    suppressPointerClick = true;
    if (unavailable()) return;
    beginPress(event, held => press(event, held));
  };
  const press = (event, held) => {
    if (element.isConnected === false || unavailable()) return;
    if (!controller.begin(id, () => resolveStep(event), held)) return;
    pointerId = Number.isFinite(event.pointerId) ? event.pointerId : 1;
    element.focus?.({ preventScroll: true });
    try {
      element.setPointerCapture?.(pointerId);
    } catch {
      // Document-level release listeners below retain a complete press lifecycle
      // when a browser cannot capture this particular pointer.
    }
    element.classList?.add?.("is-step-held");
  };
  const onPointerUp = event => finishPointer(event, true);
  const onPointerCancel = event => finishPointer(event, false);
  const onLostPointerCapture = event => {
    if (pointerId !== null) finishPointer(event, false);
  };
  const onClick = event => {
    if (suppressPointerClick && Number(event.detail) > 0) {
      suppressPointerClick = false;
      event.preventDefault?.();
      return;
    }
    if (unavailable()) return;
    const selection = resolveStep(event);
    if (selection) tap?.(selection);
  };
  const onKeyDown = event => {
    if (!keyboardActivation || event.isComposing || event.ctrlKey || event.metaKey
      || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (keyboardKey !== null && !controller.isActive(id)) keyboardKey = null;
    if (event.repeat || keyboardKey !== null || unavailable()) return;
    if (!controller.begin(id, () => resolveStep(event))) return;
    keyboardKey = event.key;
    element.classList?.add?.("is-step-held");
  };
  const onKeyUp = event => {
    if (!keyboardActivation || keyboardKey === null || event.key !== keyboardKey) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    keyboardKey = null;
    controller.end(id, { observe: true, defer: true });
    element.classList?.remove?.("is-step-held");
  };

  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("pointerup", onPointerUp);
  element.addEventListener("pointercancel", onPointerCancel);
  element.addEventListener("lostpointercapture", onLostPointerCapture);
  element.addEventListener("click", onClick);
  eventRoot?.addEventListener?.("pointerup", onPointerUp);
  eventRoot?.addEventListener?.("pointercancel", onPointerCancel);
  if (keyboardActivation) {
    element.addEventListener("keydown", onKeyDown);
    element.addEventListener("keyup", onKeyUp);
    eventRoot?.addEventListener?.("keyup", onKeyUp);
  }

  return () => {
    element.removeEventListener?.("pointerdown", onPointerDown);
    element.removeEventListener?.("pointerup", onPointerUp);
    element.removeEventListener?.("pointercancel", onPointerCancel);
    element.removeEventListener?.("lostpointercapture", onLostPointerCapture);
    element.removeEventListener?.("click", onClick);
    eventRoot?.removeEventListener?.("pointerup", onPointerUp);
    eventRoot?.removeEventListener?.("pointercancel", onPointerCancel);
    if (keyboardActivation) {
      element.removeEventListener?.("keydown", onKeyDown);
      element.removeEventListener?.("keyup", onKeyUp);
      eventRoot?.removeEventListener?.("keyup", onKeyUp);
    }
  };
}

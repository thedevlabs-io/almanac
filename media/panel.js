// The only script in a webview. The extension renders the HTML and this shows
// it, reports what was pressed, and keeps the reader's place when it changes.
(() => {
  const vscode = acquireVsCodeApi();
  const root = document.getElementById("root");
  const sizes = document.getElementById("sizes");
  const tip = document.getElementById("tip");
  const live = document.getElementById("live");
  /** Until when a new version of the page counts as the answer to something the reader did. */
  let askedUntil = 0;
  const send = (type, value) => {
    askedUntil = Date.now() + 1000;
    vscode.postMessage({ type, value });
  };

  /** A way to find the same control again in the next version of the page. */
  function nameOf(element) {
    if (!element || !root.contains(element)) return undefined;
    if (element.id) return `#${CSS.escape(element.id)}`;
    if (element.dataset.send) {
      return `[data-send="${CSS.escape(element.dataset.send)}"][data-value="${CSS.escape(element.dataset.value)}"]`;
    }
    if (element.dataset.check) return `[data-check][value="${CSS.escape(element.value)}"]`;
    const form = element.closest("form[data-form]");
    if (form && element.name) {
      const value = element.type === "radio" ? `[value="${CSS.escape(element.value)}"]` : "";
      return `form[data-form="${form.dataset.form}"] [name="${element.name}"]${value}`;
    }
    if (element.tagName === "SUMMARY") {
      const all = [...root.querySelectorAll("summary")];
      return { summary: all.indexOf(element) };
    }
    return undefined;
  }

  function find(name) {
    return typeof name === "object" ? root.querySelectorAll("summary")[name.summary] : name && root.querySelector(name);
  }

  const isPick = (input) => input.type === "radio" || input.type === "checkbox";
  const isChanged = (input) => (isPick(input) ? input.checked !== input.defaultChecked : input.value !== input.defaultValue);

  /**
   * Shows a new version of the page. The page redraws by itself while somebody
   * reads it, so whatever they were doing stays: where the focus was, what they
   * had typed, which boxes were open and how far they had scrolled.
   */
  function show({ body, css, reset }) {
    const active = document.activeElement;
    const focused = nameOf(active);
    const caret = !reset && active.type === "text" ? [active.selectionStart, active.selectionEnd] : undefined;
    const typed = reset
      ? []
      : [...root.querySelectorAll("form[data-form] input")]
          .filter(isChanged)
          .map((input) => [nameOf(input), input.value, input.checked]);
    const open = [...root.querySelectorAll("details")].map((each) => each.open);
    const keys = [...root.querySelectorAll("details[data-key]")].filter((each) => each.open).map((each) => each.dataset.key);
    const sideways = [...root.querySelectorAll(".scroll")].map((each) => each.scrollLeft);
    const problem = reset ? "" : root.querySelector(".problem")?.textContent;
    const page = document.scrollingElement.scrollTop;
    const covers = root.querySelector(".covers")?.textContent;
    const day = root.querySelector(".card.day h2")?.textContent;

    hideTip();
    sizes.textContent = css;
    root.innerHTML = body;

    const boxes = [...root.querySelectorAll("details")];
    boxes.forEach((box, index) => {
      box.open = box.dataset.key ? keys.includes(box.dataset.key) : boxes.length === open.length && open[index];
    });
    for (const [name, value, checked] of typed) {
      const input = find(name);
      if (input) {
        if (isPick(input)) input.checked = checked;
        else input.value = value;
      }
    }
    const scrolls = [...root.querySelectorAll(".scroll")];
    if (scrolls.length === sideways.length) scrolls.forEach((each, index) => (each.scrollLeft = sideways[index]));
    else toTheEnd();
    if (problem && root.querySelector(".problem")) root.querySelector(".problem").textContent = problem;
    prepareRoving();
    const again = find(focused);
    again?.focus({ preventScroll: true });
    if (caret && again?.type === "text") again.setSelectionRange(...caret);
    document.scrollingElement.scrollTop = page;
    const opened = root.querySelector(".card.day");
    if (opened && opened.querySelector("h2").textContent !== day) opened.scrollIntoView({ block: "nearest" });

    const now = root.querySelector(".covers")?.textContent;
    if (now && now !== covers) live.textContent = now;
  }

  /**
   * A half typed date reads as empty, so it cannot be put back after a redraw.
   * A page that comes by itself waits until the reader leaves the field. Any page
   * waits while a button is held down: a new one would take it away, and the
   * press would do nothing.
   */
  let held;
  let pressed = false;
  const isTyping = () => root.contains(document.activeElement) && ["date", "number"].includes(document.activeElement.type);

  function arrived(news) {
    // A form that was sent is emptied, also when a later page came while it waited.
    const page = { ...news, reset: news.reset || held?.reset };
    held = pressed || (isTyping() && !page.reset && Date.now() > askedUntil) ? page : undefined;
    if (held) return;
    askedUntil = 0;
    show(page);
  }

  // After what is going on: a click comes right after the button is let go.
  const later = () =>
    window.setTimeout(() => {
      if (held) arrived(held);
    });
  const press = (down) => () => {
    pressed = down;
    if (!down) later();
  };
  root.addEventListener("focusout", later);
  root.addEventListener("pointerdown", press(true));
  for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, press(false));
  // Let go outside of the page.
  root.addEventListener("pointermove", ({ buttons }) => {
    if (pressed && buttons === 0) press(false)();
  });

  /** A calendar opens at today, which is its right end. */
  function toTheEnd() {
    for (const each of root.querySelectorAll(".scroll[data-end]")) each.scrollLeft = each.scrollWidth;
  }

  /** A chart is one stop for the Tab key. The arrow keys move inside it. */
  function prepareRoving() {
    for (const group of root.querySelectorAll("[data-roving]")) {
      const stops = [...group.querySelectorAll("button:not(:disabled)")];
      const start = stops.find((stop) => stop.classList.contains("on")) ?? stops[stops.length - 1];
      for (const stop of stops) stop.tabIndex = stop === start ? 0 : -1;
    }
  }

  let deletedUntil = 0;

  root.addEventListener("click", (event) => {
    const button = event.target.closest("[data-send]");
    if (!button || button.disabled) return;
    // The next one moves under the pointer when one is deleted.
    if (button.dataset.send === "deleteCorrection" && Date.now() < deletedUntil) return;
    if (button.dataset.send === "deleteCorrection") deletedUntil = Date.now() + 1000;
    send(button.dataset.send, button.dataset.value);
  });

  root.addEventListener("change", (event) => {
    if (event.target.dataset.check) {
      const on = [...root.querySelectorAll(`[data-check="${event.target.dataset.check}"]`)].filter((box) => box.checked);
      send(event.target.dataset.check, on.map((box) => box.value));
    }
  });

  /** A second press before the answer to the first would save the same thing twice. */
  let answeredBy = 0;

  root.addEventListener("submit", (event) => {
    event.preventDefault();
    if (Date.now() < answeredBy) return;
    answeredBy = Date.now() + 1000;
    send(event.target.dataset.form, Object.fromEntries(new FormData(event.target)));
  });

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideTip();
    const tab = event.target.closest('[role="tab"]');
    const group = tab ? tab.parentElement : event.target.closest("[data-roving]");
    if (!group) return;
    const across = tab ? 1 : Number(group.dataset.roving);
    const stops = [...group.querySelectorAll("button:not(:disabled)")];
    const at = stops.indexOf(event.target.closest("button"));
    const steps = {
      ArrowRight: across,
      ArrowLeft: -across,
      ...(tab ? {} : { ArrowDown: 1, ArrowUp: -1 }),
      Home: -at,
      End: stops.length - 1 - at,
    };
    if (at === -1 || !(event.key in steps)) return;
    event.preventDefault();
    const next = stops[at + steps[event.key]];
    if (!next) return;
    for (const stop of stops) stop.tabIndex = stop === next ? 0 : -1;
    next.focus();
    if (tab) send("tab", next.dataset.value);
  });

  function hideTip() {
    tip.hidden = true;
  }

  function showTip(mark) {
    tip.replaceChildren(
      ...mark.dataset.tip.split("\n").map((line, index) => {
        const row = document.createElement(index === 0 ? "strong" : "span");
        row.textContent = line;
        return row;
      })
    );
    tip.hidden = false;
    const at = mark.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, at.left + at.width / 2 - width / 2), window.innerWidth - width - 8);
    const above = at.top - height - 8;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${above < 8 ? at.bottom + 8 : above}px`;
  }

  for (const type of ["pointerover", "focusin"]) {
    root.addEventListener(type, (event) => {
      const mark = event.target.closest("[data-tip]");
      if (mark) showTip(mark);
      else hideTip();
    });
  }
  root.addEventListener("pointerleave", hideTip);
  root.addEventListener("focusout", hideTip);
  window.addEventListener("scroll", hideTip, { capture: true, passive: true });

  window.addEventListener("message", ({ data }) => {
    if (data?.type === "view") {
      arrived(data);
    } else if (data?.type === "problem") {
      answeredBy = 0;
      const problem = root.querySelector(".problem");
      if (problem) problem.textContent = data.text;
    }
  });

  prepareRoving();
  toTheEnd();
  send("ready", "");
})();

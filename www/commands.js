// Reversible XC panel controls. Device commands use a separate, native dispatcher.
window.XCCommands = (() => {
  function parse(raw) {
    const input = raw.toLowerCase().trim()
      .replace(/^(?:(?:hey|ok(?:ay)?)[, ]+)?(?:x[ .-]*c|ex see)[, ]+/i, "")
      .replace(/\s*[, ]*please[.!?]*$/, "").replace(/[.!?]+$/, "")
      .replace(/\s+/g, " ");
    const result = {};
    let action;
    for (let clause of input.split(/\s*(?:[,;.]|\band then\b|\band\b|\bthen\b|&)\s*/)) {
      clause = clause.replace(/^(?:and |then )?(?:(?:can|could|would) you )?(?:please )?/, "");
      if (!clause) continue;
      const verb = clause.match(/^(open|show|display|bring up|pull up|turn on|close|hide|dismiss|turn off|put away) /);
      if (verb) {
        action = /^(open|show|display|bring up|pull up|turn on)$/.test(verb[1]);
        clause = clause.slice(verb[0].length);
      }
      if (action === undefined) return null;
      const noun = clause.replace(/^(?:me )?(?:the |my |your |our )?/, "")
        .replace(/ (?:widget|panel|window|box)$/, "");
      if (/^(?:chat|messages|conversation|transcript|chat log)$/.test(noun)) result.chat = action;
      else if (/^(?:clock|local time|time|date)$/.test(noun)) result.clock = action;
      else if (/^(?:all|both|everything|all panels|all widgets|both panels|both widgets)$/.test(noun)) {
        result.chat = result.clock = action;
      } else return null;
    }
    return Object.keys(result).length ? result : null;
  }

  function install({ openView, formatTime }) {
    const $ = selector => document.querySelector(selector);
    const state = { chat: false, clock: false };
    const chat = $(".conversation-card");
    chat.id = "chat-panel";
    const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    const expandIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M4 14v6h6M20 4l-7 7m-9 9 7-7"/></svg>';
    $(".conversation-heading").insertAdjacentHTML("beforeend",
      '<div class="panel-actions"><button type="button" data-nav="chat" aria-label="Expand chat" title="Expand chat">' +
      expandIcon + '</button><button type="button" id="close-chat" aria-label="Close chat" title="Close chat">' +
      closeIcon + '</button></div>');
    $(".assistant-layout").insertAdjacentHTML("beforeend",
      '<section id="clock-panel" aria-label="Local clock" hidden>' +
      '<div class="clock-heading"><span>Local time</span><button type="button" id="close-clock" aria-label="Close clock" title="Close clock">' +
      closeIcon + '</button></div><time id="dial-time"></time><span id="dial-date"></span></section>');

    function tick() {
      if (!state.clock) return;
      const now = new Date();
      $("#dial-time").textContent = formatTime(now);
      $("#dial-date").textContent = new Intl.DateTimeFormat(undefined, {
        weekday: "short", month: "short", day: "numeric"
      }).format(now);
    }
    setInterval(tick, 5000);

    function apply(changes) {
      Object.assign(state, changes);
      for (const panel of ["chat","clock"]) {
        const visible = state[panel];
        const toggle = $("#" + panel + "-toggle");
        const label = (visible ? "Close " : "Open ") + panel;
        toggle.setAttribute("aria-expanded", String(visible));
        toggle.setAttribute("aria-controls",panel + "-panel");
        toggle.setAttribute("aria-label",label);
        toggle.title = label;
        document.body.classList.toggle("has-" + panel, visible);
      }
      $("#clock-panel").hidden = !state.clock;
      tick();
      if (state.chat) $("#messages").scrollTop = $("#messages").scrollHeight;
    }
    for (const panel of ["chat","clock"]) {
      const toggle = $("#" + panel + "-toggle");
      toggle.addEventListener("click", () => {
        apply({[panel]: !state[panel]});
        if (panel === "chat" && state.chat && matchMedia("(pointer:fine)").matches) {
          $("#message-input").focus({ preventScroll: true });
        }
      });
      $("#close-" + panel).addEventListener("click", () => {
        apply({[panel]:false});
        toggle.focus({preventScroll:true});
      });
    }
    apply(state);
    return {
      reset() { apply({chat:false,clock:false}); },
      back() {
        const panel = state.chat ? "chat" : state.clock ? "clock" : "";
        if (!panel) return false;
        $("#close-" + panel).click();
        return true;
      },
      run(text) {
        const changes = parse(text);
        if (!changes) return "";
        if (document.body.dataset.screen !== "voice") openView("assistant");
        apply(changes);
        if (changes.chat === changes.clock) return changes.chat ? "Chat and clock are open." : "Both panels are closed.";
        return Object.entries(changes).map(([key, visible]) =>
          (key === "chat" ? "Chat" : "Clock") + (visible ? " open." : " closed.")).join(" ");
      }
    };
  }
  return { parse, install };
})();

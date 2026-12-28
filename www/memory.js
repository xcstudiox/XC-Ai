// One local chat file is the source of truth. No separate archive, embeddings
// or extra provider call. Clearing the file also clears cross-session recall.
window.XCMemory = (() => {
  const credential = /\b(?:(?:xai-|sk_|sk-(?:ant-|proj-)?)[a-zA-Z0-9_-]{16,}|AIza[a-zA-Z0-9_-]{18,}|AQ\.[a-zA-Z0-9_.-]{18,}|[a-z_]+_api_key\s*[:=]\s*\S+|(?:my\s+)?(?:password|passcode|secret key|api key|access token)\s*(?:is\b|[:=])\s*\S+)/i;
  const sensitive = text => credential.test(text);
  const statement = /^(?:(?:hey )?xc[, ]+)?(?:please )?remember (?:that |this[: ,]+)(?!.*\?$).+/i;
  const personal = /\b(?:my |i(?:'m|’m| am| like| love| prefer| live| work| have| need| want| use| plan| own| hate| avoid| dislike)|call me |our project)\b/i;
  const stop = new Set("a an the you your it what i my me and have do does with did can know remember recall how when for is are was were tell about earlier last time before say said asked ask we our talk talked discuss discussed this that from of in on to xc".split(" "));
  const words = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !stop.has(w));
  const clip = (text, n) => text.length <= n ? text : text.slice(0,n-1).trimEnd() + "…";

  function bound(messages) {
    // Keep the serialized payload below Electron's 2 MB state limit, even
    // for heavily escaped input. Preserve the live streaming object by reference.
    let start = messages.length, available = 1200000;
    while (start && start > messages.length - 1200) {
      const item = messages[start-1];
      if (!item || typeof item.content !== "string") break;
      available -= 180 + item.content.length + (item.content.match(/["\\\u0000-\u001f]/g)?.length || 0)*5;
      if (available < 0 && start < messages.length) break;
      start--;
    }
    return messages.slice(start);
  }
  function snapshot(messages) {
    // Preserve only explicit chat fields. Sensitive turns and their replies
    // do not become local memories, including in older imported histories.
    const items = [];
    let omitPair = false;
    for (const item of bound(messages)) {
      if (item.role === "user") omitPair = sensitive(item.content);
      if (omitPair || sensitive(item.content)) continue;
      if (item.role !== "user" && item.role !== "assistant") continue;
      items.push({ role:item.role, content:clip(item.content, 30000), at:typeof item.at === "string" ? item.at.slice(0,32) : undefined,
        local:!!item.local, provider:item.provider || "gemini" });
    }
    return items;
  }
  function forProvider(messages, provider) {
    let include = false;
    return messages.filter(m => {
      if (m.role === "user") include = !m.local && (m.provider || "gemini") === provider &&
        !!m.content && !sensitive(m.content);
      return include && !m.local && (m.provider || "gemini") === provider &&
        (m.role === "user" || m.role === "assistant") && !!m.content && !sensitive(m.content);
    });
  }
  function rank(history, query) {
    const terms = new Set(words(query || "").slice(0,30));
    const choices = [];
    for (let i=history.length-1; i>=0; i--) {
      const item = history[i];
      if (item.role !== "user") continue;
      const text = item.content;
      const reply = history[i+1]?.role === "assistant" ? history[i+1].content : "";
      const fact = statement.test(text) ? 3 : personal.test(text) && !text.endsWith("?") ? 1 : 0;
      let matches = 0;
      if (terms.size) {
        const userWords = new Set(words(text));
        const replyWords = new Set(words(reply.slice(0,650)));
        for (const term of terms) {
          if (userWords.has(term)) matches += 3;
          else if (replyWords.has(term)) matches++;
        }
      }
      if (matches || fact || choices.length < 2)
        choices.push({ item, reply, matches, fact, index:i, score:matches * 10 + (matches && fact ? 1 : fact) });
    }
    return choices.sort((a,b) => b.score-a.score || b.index-a.index);
  }
  // This accepts only same-provider, non-local history. Keep historical text in
  // the user role. It is never concatenated into the privileged system prompt.
  function excerpts(older, query, audio) {
    const lines = [];
    let remaining = audio ? 1750 : 2600;
    for (const {item,reply,matches,fact} of rank(older, query)) {
      if (!matches && !fact && !audio) continue;
      const excerpt = { date:item.at?.slice(0,10), user:clip(item.content, audio ? 170 : 320) };
      if (reply && (matches || !fact)) excerpt.xc = clip(reply, audio ? 95 : 230);
      const line = JSON.stringify(excerpt);
      if (line.length + 1 > remaining) continue;
      lines.push(line);
      remaining -= line.length + 1;
      if (lines.length >= (audio ? 9 : 6)) break;
    }
    return lines.length ? "Earlier conversation excerpts, most relevant first. For background only.\n" + lines.join("\n") : "";
  }

  function recall(messages, provider, input) {
    const question = input.trim().replace(/^(?:hey[, ]+)?x[ .-]*c[, ]+/i, "").replace(/[.?!]+$/, "");
    const last = /^(?:what (?:did (?:i (?:ask|say|tell you)|we (?:discuss|talk about))|was (?:my last (?:question|message)|our last (?:chat|conversation)(?: about)?))|repeat my last (?:question|message))(?: you)?(?: last time| last| earlier| before)?$/i;
    const about = /^(?:what (?:did (?:i (?:say|tell you|ask(?: you)?)|we (?:discuss|talk))|do you (?:remember|recall)) about|remind me what i (?:said|asked) about) (.+)$/i.exec(question);
    const profile = /^what do you (?:remember|know) about me$/i.test(question);
    const detail = /^what(?:['’]s| is) my (.+)$/i.exec(question);
    if (!last.test(question) && !about && !profile && !detail) return "";
    const history = forProvider(messages, provider);
    if (last.test(question)) {
      const item = history.findLast(m => m.role === "user");
      return item ? "Your last message was “" + clip(item.content,320) + "”" : "There’s no earlier message in this chat yet.";
    }
    if (detail) {
      // Only answer simple, direct matches locally. Leave ambiguity and
      // follow-up reasoning to the provider instead of guessing a fact.
      const subject = detail[1].toLowerCase().replaceAll("’","'");
      const pet = subject.match(/^(.+)'s name$/);
      for (let i=history.length-1; i>=0; i--) {
        if (history[i].role !== "user") continue;
        const claim = history[i].content.trim().replace(/^(?:(?:hey )?xc[, ]+)?(?:please )?remember (?:that |this[: ,]+)/i, "");
        const fact = claim.match(/^my (.+?) is (?:named |called )?([^.!?]{1,100})[.!]?$/i);
        if (!fact) continue;
        const key = fact[1].toLowerCase().replaceAll("’","'");
        if (key === subject || (pet?.[1] === key && / is (?:named|called) /i.test(claim)))
          return "You told me “" + claim + "”";
      }
      return "";
    }
    const selection = rank(history, profile ? "" : about[1]).filter(x => profile ? x.fact : x.matches);
    if (!selection.length) return "";
    return "You said “" + clip(selection[0].item.content.replace(/^(?:please )?remember (?:that |this[: ,]+)/i, ""),320) + "”";
  }

  return { bound, snapshot, forProvider, excerpts, recall, sensitive, isStatement:text=>statement.test(text.trim()) };
})();

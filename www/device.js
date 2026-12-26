// Device actions are a small local command language. Everything after "type"
// belongs to the note, including commas, "and", and words that sound like commands.
window.XCDevice = (() => {
  const pages = new Map(Object.entries({
    "":"settings", system:"settings", device:"settings", windows:"settings", android:"settings",
    pc:"settings", computer:"settings", phone:"settings", mobile:"settings",
    wifi:"wifi", "wi-fi":"wifi", "wi fi":"wifi", bluetooth:"bluetooth", display:"display",
    brightness:"display", sound:"sound", volume:"sound", audio:"sound", battery:"battery",
    power:"battery", storage:"storage", apps:"apps", app:"apps", "installed apps":"apps",
    network:"network", internet:"network", notification:"notifications", notifications:"notifications",
    privacy:"privacy", accessibility:"accessibility", "date and time":"date", about:"about"
  }));
  const folders = new Set(["downloads","pictures","documents","music","videos","desktop"]);
  const aliases = new Map([["file explorer","files"],["explorer","files"],["file manager","files"],
    ["web browser","browser"],["internet browser","browser"],["calc","calculator"]]);
  const prefix = /^(?:(?:hey|ok(?:ay)?)[, ]+)?(?:x[ .-]*c|ex see)[,.:! ]+/i;
  const open = /^(?:open|launch|start|go to|take me to|bring up|pull up|show)(?: up)?\s+(?:(?:the|my)\s+)?/i;
  function content(text) {
    const value=text.trim();
    const quoted=value.match(/^(?:"([\s\S]*)"|“([\s\S]*)”)[.!?]?$/);
    return quoted ? (quoted[1] || quoted[2] || "") : value;
  }
  function note(text) {
    const value=content(text);
    return value ? {action:"note",value} : {action:"dictate",value:""};
  }
  // The destination is an enum. Native code builds the URL and encodes the
  // entire query, so even a spoken URL or a second verb stays plain text.
  function web(input) {
    const line=input.replace(/[.!?]+$/,"").trim();
    const engine=which=>/^you/i.test(which) ? "youtube" : "google";
    const query=(which,words)=>({action:engine(which),value:content(words).trim()});
    const ask=line.match(/^(?:(?:open )?(google|you\s*tube)(?: and)? search|search (?:on )?(google|you\s*tube))$/i);
    if(ask && !/^open (?:google|you\s*tube) search$/i.test(line))return {action:"search",value:engine(ask[1]||ask[2])};
    const direct=line.match(/^(?:open|launch|go to|take me to|pull up|bring up) (?:the )?(google|you\s*tube)(?:\.com)?(?: search| website| app)?(?: please)?$/i);
    if(direct)return query(direct[1],"");
    let match=line.match(/^(?:open|launch|go to|pull up) (google|you\s*tube)(?:\.com)?[,. ]+(?:(?:and then|and|then) )?(?:search|look up|find)(?: for)?[,: ]+(.+)$/i);
    if(match)return query(match[1],match[2]);
    match=line.match(/^(?:search|look up|find|play) (?:for )?(.+?) (?:on|in|using) (google|you\s*tube)(?:\.com)?$/i);
    if(match)return query(match[2],match[1]);
    match=line.match(/^(?:search|find|look up) (?:on |in )?(google|you\s*tube)(?:\.com)?(?: for)?[,: ]+(.+)$/i);
    if(match)return query(match[1],match[2]);
    match=line.match(/^(google|you\s*tube) search(?: for)?[,: ]+(.+)$/i);
    if(match)return query(match[1],match[2]);
    match=line.match(/^(?:google|search for|look up|search the web for)[,: ]+(.+)$/i);
    if(match)return query("google",match[1]);
    return null;
  }
  function parse(text) {
    const input=text.trim().replace(prefix,"").replace(/^(?:(?:can|could|would|will) you )?(?:please[, ]+)?/i,"");
    const search=web(input);
    if(search)return search;
    if (/^(?:show (?:me )?(?:the )?device commands|what (?:apps )?can you open|what can you do on (?:my|this) (?:pc|computer|phone|device))[.!?]*$/i.test(input))
      return {action:"help",value:""};
    const target=input.replace(open,"");
    const opening=target!==input;
    if(opening) {
      const write=target.match(/^(?:notes?(?: app)?|note\s*pad|a (?:new )?note)[, ]+(?:(?:and|then|and then)\s+)?(?:type|write|enter|put|say|dictate)(?:\s+out)?(?:\s+|[:,]\s*|[.!?]?$)([\s\S]*)$/i);
      if(write) return note(write[1]);
    }
    const write=input.match(/^(?:take|make|create|write|add|save|dictate)\s+(?:(?:a|one|the)\s+)?(?:new\s+)?note(?:\s+(?:saying|that says|with the text|to say))?(?:\s+|[:,]\s*|[.!?]?$)([\s\S]*)$/i);
    if(write) return note(write[1]);
    const reverse=input.match(/^(?:type|write|put)\s+(.+?)\s+(?:in|into|on)\s+(?:(?:my|the)\s+)?(?:notes?(?: app)?|note\s*pad)[.!?]?$/i);
    if(reverse) return note(reverse[1]);
    if(!opening) return null;
    const name=target.replace(/(?:[, ]+please)?[.!?]*$/i,"").replace(/\s+/g," ").trim();
    const lower=name.toLowerCase();
    if(/^(?:xc|x c|assistant|your) settings$/.test(lower))return {action:"preferences",value:""};
    const section=lower.match(/^(?:(.+) )?settings(?: app)?$/);
    const page=pages.get(section ? section[1] || "" : lower);
    if(page && (section || page!=="settings"))return {action:"settings",value:page};
    if(/^(?:notes?(?: app)?|note\s*pad|a (?:new )?note)$/.test(lower))return {action:"note",value:""};
    if(/^(?:saved notes|xc notes|notes folder)$/.test(lower))return {action:"notes",value:""};
    if(folders.has(lower.replace(/ folder$/,"")))return {action:"folder",value:lower.replace(/ folder$/,"")};
    if(!/^[\p{L}\p{N}][\p{L}\p{N} ._+'’-]{0,79}$/u.test(name) ||
       /\b(?:and|then|or|please|uninstall|remove|delete|restart|shutdown|reset|close|chat|clock)\b/i.test(name) ||
       /\.\.|\.\s|\.(?:exe|bat|cmd|ps1|lnk|com|org|net|apk)$/i.test(name))return null;
    if(/^(?:show|start) /i.test(input) && !/^(?:camera|calculator|browser|files)$/.test(lower))return null;
    return {action:"app",value:aliases.get(lower) || lower};
  }

  let serial=0;
  function invoke(action,value,signal) {
    if(signal.aborted || document.hidden)return Promise.resolve("blocked");
    if(window.xcDesktop?.deviceAction) {
      const cancel=()=>window.xcDesktop.cancelDeviceAction();
      signal.addEventListener("abort",cancel,{once:true});
      return window.xcDesktop.deviceAction(action,value).finally(()=>signal.removeEventListener("abort",cancel));
    }
    if(!window.xcAndroid?.deviceAction)return Promise.resolve("unsupported");
    return new Promise(resolve=>{
      const id=String(++serial);
      function finish(result) {
        clearTimeout(timer);
        signal.removeEventListener("abort",cancel);
        window.removeEventListener("xc-device",receive);
        resolve(result);
      }
      function cancel(){window.xcAndroid.cancelDeviceAction();finish("blocked");}
      function receive(event){if(event.detail?.id===id)finish(event.detail.text);}
      const timer=setTimeout(cancel,8000);
      window.addEventListener("xc-device",receive);
      signal.addEventListener("abort",cancel,{once:true});
      try { window.xcAndroid.deviceAction(id,action,value); } catch {finish("failed");}
    });
  }

  function create({enabled,preferences,editor,expired,dispatch=invoke}) {
    let until=0, timer, searchEngine="";
    function cancel(){
      until=0;
      searchEngine="";
      if(timer)window.clearTimeout(timer);
      timer=null;
    }
    function plan(text) {
      let command;
      if(until>Date.now()) {
        const reply=text.trim().replace(prefix,"");
        if (/^(?:never mind|nevermind|cancel(?: note| search)?|stop|forget it)[.!?]*$/i.test(reply)) {
          command={action:"cancel",value:searchEngine};
        } else if (searchEngine) {
          command={action:searchEngine,value:content(reply.replace(/[.!?]+$/,""))};
        } else command=note(reply.replace(/^(?:type|write|enter)[,: ]+/i,""));
      } else command=parse(text);
      if(!command)return null;
      const {action,value}=command;
      return {
        // Never store dictated content in the shared conversation.
        label:action==="note" && value ? "Dictated a note" : text,
        async execute(signal) {
          cancel();
          if(signal.aborted)return "";
          if(action==="preferences") {preferences();return "";}
          if(!enabled())return "Device controls are off. You can enable them in XC settings.";
          if(action==="help")return "I can open apps and settings, take notes and search the web. Try “Search YouTube for guitar lessons” or “Google the weather in Tokyo”.";
          if(action==="cancel")return value ? "Search cancelled." : "Note cancelled.";
          if(action==="dictate" || action==="search") {
            searchEngine=action==="search" ? value : "";
            until=Date.now()+45000;
            if(expired) timer=window.setTimeout(()=>{cancel();expired(action);},45000);
            if(searchEngine)return "What should I search for on "+(searchEngine==="google" ? "Google?" : "YouTube?");
            return "What should I write?";
          }
          if(value.length>4000)return action==="note" ? "A note can contain up to 4,000 characters." : "That search is too long. Try a shorter phrase.";
          const result=await dispatch(action,value,signal);
          if(signal.aborted)return "";
          if(result==="editor") {
            editor(action==="notes" ? null : value);
            return action==="notes" ? "Here are your XC notes." : "Your note is ready to edit in XC.";
          }
          if(result==="general")return "I opened the main Settings page instead.";
          if(result==="unsupported")return "Device commands need the installed Windows or Android app.";
          if(result==="blocked")return "Bring XC to the front and try again.";
          if(result==="saved")return "I saved the text in Documents, under XC Notes. Notepad couldn’t open.";
          if(result!=="opened")return action==="app" ? "I couldn’t find that app. Try its full installed name." :
            "I couldn’t open that on this device.";
          if(action==="google" || action==="youtube")return (value ? "Searching " : "Opening ")+(action==="google"?"Google.":"YouTube.");
          if(action==="note")return value ? "I opened your note." : "Opening notes.";
          if(action==="notes")return "Opening your saved notes.";
          if(action==="settings")return "Opening settings.";
          return "Opening "+value+".";
        }
      };
    }
    return {plan,cancel,get searching(){return !!searchEngine && until>Date.now();},get pending(){return until>Date.now();}};
  }
  return {parse,create};
})();

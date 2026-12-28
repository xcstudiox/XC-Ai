// Private fallback when Android has no activity that accepts dictated notes.
// Never insert note bodies into the chat or into HTML.
window.createXCNotes = function (onClose) {
  const el = id => document.getElementById(id);
  const dialog=el("xc-notes"), choose=el("choose-note"), editor=el("note-body");
  const status=el("note-status"), save=el("save-note");
  const key="xc.notes.v1";
  let notes=[], selected="", initial="", discard=false;
  function list() {
    choose.replaceChildren(new Option("New note",""));
    for(const item of notes) {
      choose.add(new Option(item.text.trim().split("\n")[0].slice(0,64),item.id));
    }
    choose.value=selected;
  }
  function show(id,text) {
    selected=id;
    initial=notes.find(item=>item.id===id)?.text || "";
    editor.value=text ?? initial;
    discard=false;
    status.textContent=notes.length ? "Saved notes stay in XC on this device." : "Save here if your phone has no compatible notes app.";
    choose.value=id;
  }
  function canLeave() {
    if(initial===editor.value || discard)return true;
    status.textContent="Unsaved changes. Save first, or repeat to discard.";
    discard=true;
    return false;
  }
  function close(){if(canLeave())dialog.close();}
  el("dismiss-notes").addEventListener("click",close);
  editor.addEventListener("input",()=>{discard=false;});
  choose.addEventListener("change",()=>{
    if(!canLeave()){choose.value=selected;return;}
    show(choose.value);
  });
  save.addEventListener("click",()=>{
    if(!editor.value.trim()) {status.textContent="Write something first.";return;}
    const item={id:selected || crypto.randomUUID(),text:editor.value};
    const updated=[item,...notes.filter(n=>n.id!==selected)];
    try { localStorage.setItem(key,JSON.stringify(updated)); }
    catch {status.textContent="Storage is full or unavailable. Your draft is still here.";return;}
    notes=updated;
    selected=item.id;
    initial=item.text;
    list();
    status.textContent="Saved. Say “Show saved notes” to find it later.";
  });
  dialog.addEventListener("cancel",event=>{event.preventDefault();close();});
  dialog.addEventListener("close",()=>{
    // The close event is queued. A new voice command may have already
    // reopened the dialog with another draft when this handler runs.
    if (dialog.open) return;
    editor.value="";
    choose.replaceChildren();
    notes=[];
    initial="";
    onClose();
  });
  return {
    get active(){return dialog.open;},
    close,
    open(text) {
      try {
        const saved=JSON.parse(localStorage.getItem(key)||"[]");
        notes=saved.filter(n=>n && typeof n.text==="string" && typeof n.id==="string");
      } catch {notes=[];}
      list();
      show(text===null && notes.length ? notes[0].id : "",text);
      dialog.showModal();
      editor.focus();
    }
  };
};

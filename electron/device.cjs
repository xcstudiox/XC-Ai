// A device command can only select an OS-provided target. Dictation is file
// content and application names are lookup keys, never executable arguments.
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");
const exec = promisify(execFile);
const windows = process.env.SystemRoot || "C:\\Windows";
const system = file => path.join(windows, "System32", file);
const pages = new Map(Object.entries({
  settings:"ms-settings:", wifi:"ms-settings:network-wifi", bluetooth:"ms-settings:bluetooth",
  sound:"ms-settings:sound", display:"ms-settings:display", privacy:"ms-settings:privacy",
  battery:"ms-settings:batterysaver", apps:"ms-settings:appsfeatures", network:"ms-settings:network-status",
  notifications:"ms-settings:notifications", storage:"ms-settings:storagesense", date:"ms-settings:dateandtime",
  accessibility:"ms-settings:easeofaccess", about:"ms-settings:about"
}));
const folders = new Set(["downloads","pictures","documents","music","videos","desktop"]);
const aliases = new Map([["chrome","googlechrome"],["edge","microsoftedge"],["word","microsoftword"],
  ["excel","microsoftexcel"],["vscode","visualstudiocode"],["store","microsoftstore"]]);

function childEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !/_API_KEY$/i.test(key)));
}

function launch(executable,args) {
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{shell:false,stdio:"ignore",detached:true,env:childEnvironment()});
    child.once("error",reject);
    child.once("spawn",()=>{child.unref(); resolve();});
  });
}

let catalog, expires=0;
async function installedApps() {
  if (catalog && Date.now()<expires) return catalog;
  // The script is constant. Neither the utterance nor the note enters PowerShell.
  const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress";
  const {stdout}=await exec(system("WindowsPowerShell\\v1.0\\powershell.exe"),
    ["-NoProfile","-NonInteractive","-Command",script],
    {windowsHide:true,timeout:20000,maxBuffer:4*1024*1024,env:childEnvironment()});
  catalog=stdout.trim() ? [].concat(JSON.parse(stdout)) : [];
  expires=Date.now()+60000;
  return catalog;
}

function lookup(apps,name) {
  const key = text => text.normalize("NFKC").toLowerCase().replace(/[\s._-]/g,"");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._+'’-]{0,79}$/u.test(name)) return null;
  const exact=key(name);
  const candidates=apps.filter(app=>typeof app.Name==="string" && typeof app.AppID==="string" &&
    !/\b(?:uninstall|remove|uninstaller|setup|shutdown|restart|logoff|reset)\b/i.test(app.Name) &&
    !/[\\/:<>"|?*\x00-\x1f]/.test(app.AppID) && app.AppID.length<=256 && app.AppID.length>0);
  let matches=candidates.filter(app=>key(app.Name)===exact);
  if(!matches.length && aliases.has(exact)) matches=candidates.filter(app=>key(app.Name)===aliases.get(exact));
  return matches.length===1 ? matches[0] : null;
}

function createDevice({shell,documents,getPath,launchApp=launch,apps=installedApps,active}) {
  const notes=path.join(documents,"XC Notes");
  const explorer=path.join(windows,"explorer.exe");
  return async function execute(action,value) {
    if(!active() || typeof value!=="string" || value.length>4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) return "blocked";
    try {
      if (action==="google" || action==="youtube") {
        const google=action==="google";
        const url=new URL(google ? "https://www.google.com/" : "https://www.youtube.com/");
        if(value.trim()) {
          url.pathname=google ? "/search" : "/results";
          url.searchParams.set(google ? "q" : "search_query",value.trim());
        }
        await shell.openExternal(url.href);
      } else if (action==="settings" && pages.has(value)) {
        await shell.openExternal(pages.get(value));
      } else if (action==="note") {
        const args=[];
        if(value.trim()){
          await fs.mkdir(notes,{recursive:true});
          if((await fs.lstat(notes)).isSymbolicLink() || !active())return "blocked";
          const filename=new Date().toISOString().slice(0,19).replace(/[T:]/g,"-")+"-"+randomUUID().slice(0,8)+".txt";
          const file=path.join(notes,filename);
          await fs.writeFile(file,"\ufeff"+value.replace(/\r?\n/g,"\r\n"),{encoding:"utf8",flag:"wx"});
          if(!active())return "saved";
          args.push(file);
        }
        try { await launchApp(system("notepad.exe"),args); }
        catch { return args.length ? "saved" : "failed"; }
      } else if(action==="notes" && !value) {
        await fs.mkdir(notes,{recursive:true});
        if(!active())return "blocked";
        await launchApp(explorer,[notes]);
      } else if (action==="folder" && folders.has(value)) {
        await launchApp(explorer,[getPath(value)]);
      } else if(action==="app") {
        if(value==="calculator") await launchApp(system("calc.exe"),[]);
        else if(value==="files") await launchApp(explorer,[]);
        else if(value==="camera") await shell.openExternal("microsoft.windows.camera:");
        else {
          const app=lookup(await apps(),value==="browser" ? "edge" : value);
          if(!app)return "missing";
          if(!active())return "blocked";
          await launchApp(explorer,["shell:AppsFolder\\"+app.AppID]);
        }
      } else return "missing";
      return "opened";
    } catch { return "failed"; }
  };
}

module.exports={createDevice,lookup};

const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
let done=false;
function runStartupScan(){ if(done) return; done=true; try{ const dir=path.join(__dirname,"../commands"); const files=fs.readdirSync(dir).filter(f=>f.endsWith(".js")); let ok=0; const bad=[]; for(const f of files){ try{ new vm.Script(fs.readFileSync(path.join(dir,f),"utf8"),{filename:f}); ok++; }catch(_e){ bad.push(f); } } console.log(`---\n*STARTUP COMMAND SUITE AUDIT*\nTotal Files Scanned: ${files.length}\nValid Commands: ${ok}\nErrors Found: ${bad.length}\n---`); }catch(e){ console.log("[startup-scan] failed:",e.message); } }
module.exports={runStartupScan};

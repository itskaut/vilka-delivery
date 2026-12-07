import {spawn} from 'node:child_process';
const children = [];
let stopping = false;
function stop(code) {
  if(stopping) return;
  stopping = true;
  process.exitCode = code;
  for(const child of children) child.kill();
}
for(const name of ['catalog','orders','identity','gateway']) {
  const child = spawn(process.execPath,[name+'.mjs'],{cwd:new URL('.',import.meta.url),stdio:'inherit'});
  children.push(child);
  child.on('exit',code=>{ if(!stopping) stop(code || 1); });
  child.on('error',()=>stop(1));
}
process.on('SIGINT',()=>stop(0));
process.on('SIGTERM',()=>stop(0));

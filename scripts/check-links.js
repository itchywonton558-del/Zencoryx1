// Simple local check: every href/src in docs/*.html that is relative exists on disk.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','docs');
let bad=0,checked=0;
function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(p.endsWith('.html'))check(p);}}
function check(file){
  const html=fs.readFileSync(file,'utf8');
  const re=/(?:href|src)="([^"#]+)"/g; let m;
  while((m=re.exec(html))){const u=m[1]; if(/^(https?:|mailto:|data:|\/\/)/.test(u))continue;
    checked++; const target=path.join(path.dirname(file),u.split('?')[0]);
    if(!fs.existsSync(target)){console.log('BROKEN',path.relative(root,file),'->',u);bad++;}
  }
}
walk(root);
console.log(`checked ${checked} relative links, broken: ${bad}`);
process.exit(bad?1:0);

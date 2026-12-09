import fs from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd(),lock=JSON.parse(await fs.readFile('package-lock.json','utf8'));
const notices=['# Avisos de software de terceros','Dependencias de producción distribuidas con ReTech.IA. Cada paquete conserva su licencia. El lector web-ifc usa MPL-2.0; su código fuente original se publica en https://github.com/ThatOpen/engine_web-ifc y se utiliza sin modificar.',''];
for(const [location,record] of Object.entries(lock.packages || {})) {
 if(!location.startsWith('node_modules/') || record.dev)continue;
 const directory=path.resolve(root,location);if(!directory.startsWith(path.resolve(root,'node_modules')+path.sep))continue;
 let pkg;try{pkg=JSON.parse(await fs.readFile(path.join(directory,'package.json'),'utf8'));}catch{continue;}
 notices.push(`## ${pkg.name} ${pkg.version}`,`Licencia: ${typeof pkg.license==='string'?pkg.license:record.license || 'Ver licencia del paquete'}.`,pkg.homepage || (typeof pkg.repository==='object'?pkg.repository.url:pkg.repository) || '');
 const files=(await fs.readdir(directory)).filter(f=>/^(license|licence|copying|notice)(\.|$)/i.test(f));
 for(const name of files){try{const file=path.join(directory,name),stat=await fs.stat(file);if(stat.isFile() && stat.size<250000)notices.push(`### ${name}`,'```text',await fs.readFile(file,'utf8'),'```');}catch{}}
 notices.push('');
}
await fs.writeFile('THIRD_PARTY_NOTICES.md',notices.join('\n'),'utf8');

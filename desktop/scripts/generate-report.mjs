import { createServer } from "vite";
import { _electron as electron } from "@playwright/test";
import { mkdtemp,mkdir,writeFile,rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
const server=await createServer({server:{middlewareMode:true}});
const profile=await mkdtemp(path.join(tmpdir(),"retech-report-qa-"));
let app;
try{
  const {sampleBrief}=await server.ssrLoadModule("/src/domain/sample.ts");
  const {createPlan,createLocalDesign}=await server.ssrLoadModule("/src/domain/planner.ts");
  const {buildReportHtml}=await server.ssrLoadModule("/src/domain/report.ts");
  const plan=createPlan(sampleBrief,createLocalDesign(sampleBrief),"local");
  plan.budget={currency:"EUR",unitPrices:{gateway:100},laborHours:1.5,laborRate:40,taxPercent:21,contingencyPercent:10,notes:"Ejemplo de prueba: el gateway tiene un precio ilustrativo introducido. Las otras partidas siguen sin cotizar."};
  const html=buildReportHtml(plan);
  await mkdir("output/pdf",{recursive:true});
  await writeFile("output/pdf/retech-campus-norte.html",html,"utf8");
  const env={...process.env,RETECH_USER_DATA:profile,RETECH_HEADLESS:"1"};delete env.ELECTRON_RUN_AS_NODE;delete env.RETECH_DEV_URL;
  app=await electron.launch({args:["."],cwd:process.cwd(),env});
  const page=await app.firstWindow();await page.waitForLoadState("domcontentloaded");
  const pdf=path.resolve("output/pdf/retech-campus-norte.pdf");
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},pdf);
  await page.evaluate(value=>window.retech.exportReport(value,"Campus Norte"),html);
  console.log(`PDF generado: ${pdf}`);
}finally{
  await app?.close();await server.close();
  if(path.basename(profile).startsWith("retech-report-qa-"))await rm(profile,{recursive:true,force:true,maxRetries:12,retryDelay:250});
}

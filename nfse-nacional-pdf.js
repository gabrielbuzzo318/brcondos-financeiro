import PDFDocument from 'pdfkit';
import bwipjs from 'bwip-js';
import { DOMParser } from '@xmldom/xmldom';

// Logomarca institucional da NFS-e, extraída da referência pública do Anexo I da NT 008 v1.03.01.
const LOGO=Buffer.from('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','base64');
const clean=v=>String(v??'').trim();
const child=(n,name)=>Array.from(n?.childNodes||[]).find(x=>x.nodeType===1&&x.localName===name)||null;
const at=(n,path)=>path.split('/').reduce((p,k)=>child(p,k),n);
const val=(n,path)=>clean(at(n,path)?.textContent);
const among=(n,...keys)=>keys.map(k=>val(n,k)).find(Boolean)||'';
const date=v=>{const m=clean(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/);return m?m[3]+'/'+m[2]+'/'+m[1]+(m[4]?' '+m[4]:''):clean(v);};
const money=v=>clean(v)&&Number.isFinite(Number(v))?Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'';
const pct=v=>clean(v)&&Number.isFinite(Number(v))?Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:4})+'%':'';
const docNumber=v=>/^\d{14}$/.test(v)?v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):/^\d{11}$/.test(v)?v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4'):v;
const cep=v=>/^\d{8}$/.test(v)?v.replace(/^(\d{5})(\d{3})$/,'$1-$2'):v;
const joined=(...v)=>v.filter(Boolean).join(' • ');
const label=(s,dict)=>dict[s]||s;
function reject(msg){throw Object.assign(new Error(msg),{status:409});}
function party(n){
 const addr=at(n,'enderNac')||at(n,'end');
 return {
  doc:docNumber(among(n,'CNPJ','CPF','NIF')),name:val(n,'xNome'),im:val(n,'IM'),
  address:[val(addr,'xLgr'),val(addr,'nro'),val(addr,'xCpl'),val(addr,'xBairro')].filter(Boolean).join(', '),
  city:among(addr,'cMun','endNac/cMun','endExt/xCidade'),uf:val(addr,'UF'),cep:cep(among(addr,'CEP','endNac/CEP','endExt/cEndPost')),
  tel:val(n,'fone'),email:val(n,'email')
 };
}
export async function gerarEspelhoNfseNacional({xml,expectedKey='',expectedRps='',expectedNumber=''}){
 const root=new DOMParser().parseFromString(clean(xml),'application/xml').documentElement;
 const inf=root?.localName==='NFSe'?child(root,'infNFSe'):null;
 const dps=at(inf,'DPS/infDPS');
 if(!inf||!dps)reject('O retorno não contém uma NFS-e autorizada completa.');
 const key=clean(inf.getAttribute('Id')).replace(/^NFS/,'');
 const numero=val(inf,'nNFSe'),rps=val(dps,'nDPS'),env=val(dps,'tpAmb');
 if(!/^[A-Z0-9]{50}$/.test(key)||!numero||!rps||env!=='1')reject('XML nacional sem chave, identificação ou ambiente de produção válidos.');
 if(expectedKey&&key!==expectedKey||expectedRps&&rps!==String(expectedRps)||expectedNumber&&numero!==String(expectedNumber))reject('XML não corresponde à nota solicitada.');
 const link='https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave='+encodeURIComponent(key);
 const qr=await bwipjs.toBuffer({bcid:'qrcode',text:link,scale:3,paddingwidth:3,paddingheight:3});
 const emit=party(child(inf,'emit')),prest=party(child(dps,'prest')),toma=party(child(dps,'toma'));
 const reg=at(dps,'prest/regTrib'),serv=child(dps,'serv'),v=child(dps,'valores'),vNF=child(inf,'valores'),trib=at(v,'trib/tribMun'),fed=at(v,'trib/tribFed'),total=at(v,'trib/totTrib');
 const mapCity=x=>x===val(inf,'cLocIncid')?val(inf,'xLocIncid'):x===val(dps,'cLocEmi')?val(inf,'xLocEmi'):x;
 const p={...emit,doc:prest.doc||emit.doc,im:prest.im||emit.im};
 const rate=among(vNF,'pAliqAplic','pAliq')||val(trib,'pAliq');

 // Formulário inspirado no Anexo I da NT 008 v1.03.01. O rótulo "espelho" distingue o PDF local do arquivo do portal.
 const pdf=new PDFDocument({size:'A4',margin:10,info:{Title:'NFS-e '+numero+' - Espelho DANFSe',Author:'BRCONDOS Financeiro'}});
 const chunks=[];const completed=new Promise((resolve,reject)=>{pdf.on('data',c=>chunks.push(c));pdf.on('end',()=>resolve(Buffer.concat(chunks)));pdf.on('error',reject);});
 const X=10,Y=10,W=pdf.page.width-20,B=pdf.page.height-10,C=W/4;
 const INK='#111111',GRAY='#f2f2f2';let y=Y;
 const dateComp=date(val(dps,'dCompet'));
 const c=(title,value,span=1,opts={})=>({title,value,span,...opts});
 const title=t=>c(t,'',1,{section:true});
 function need(h){if(y+h>B-19)reject('A impressão excede uma página. Consulte o DANFSe no Portal Nacional.');}
 function rule(pos=y,width=0.5){pdf.moveTo(X,pos).lineTo(X+W,pos).lineWidth(width).strokeColor(INK).stroke();}
 function labelText(s,xx,yy,ww,size=6.6){pdf.fillColor(INK).font('Helvetica-Bold').fontSize(size).text(s,xx,yy,{width:ww,lineGap:0});}
 function valueText(s,xx,yy,ww,size=8.1){pdf.fillColor(INK).font('Helvetica').fontSize(size).text(s,xx,yy,{width:ww,lineGap:0});}
 function rowHeight(fields,totalWidth=W,min=18){
  const cw=totalWidth/4;let h=min;
  for(const f of fields){
   const ww=cw*(f.span||1)-8;
   pdf.font('Helvetica-Bold').fontSize(f.labelSize||6.6);
   const lh=pdf.heightOfString(f.title||' ',{width:ww,lineGap:0});
   if(f.section){h=Math.max(h,lh+7);continue;}
   pdf.font('Helvetica').fontSize(f.size||8.1);
   const vh=pdf.heightOfString(clean(f.value)||'-',{width:ww,lineGap:0});
   h=Math.max(h,lh+vh+6);
  }
  return h;
 }
 function drawFields(fields,yy,totalWidth=W,xx=X,min=18){
  const h=rowHeight(fields,totalWidth,min),cw=totalWidth/4;
  let offset=0;
  for(const f of fields){
   const ww=cw*(f.span||1),x=xx+offset;
   if(f.section||f.shade)pdf.rect(x+1,yy+1,ww-2,h-2).fill(GRAY);
   labelText(f.title||'',x+4,yy+2,ww-8,f.labelSize||6.6);
   if(!f.section){
    pdf.font('Helvetica-Bold').fontSize(f.labelSize||6.6);
    const lh=pdf.heightOfString(f.title||' ',{width:ww-8,lineGap:0});
    valueText(clean(f.value)||'-',x+4,yy+2+lh+1,ww-8,f.size||8.1);
   }
   offset+=ww;
  }
  return h;
 }
 function row(fields,min=18){const h=rowHeight(fields,W,min);need(h);drawFields(fields,y,W,X,min);y+=h;}
 function section(fields,min=18){rule();row(fields,min);}
 function paragraph(label,content,min=24){
  pdf.font('Helvetica').fontSize(8.1);
  const h=Math.max(min,pdf.heightOfString(clean(content)||'-',{width:W-8,lineGap:1})+16);
  need(h);labelText(label,X+4,y+2,W-8);valueText(clean(content)||'-',X+4,y+12,W-8);y+=h;
 }
 function band(s){
  rule();need(14);pdf.rect(X+1,y+1,W-2,12).fill(GRAY);
  labelText(s,X+4,y+3,W-8,7.0);y+=14;
 }
 const municipio=(d)=>{
  const known=mapCity(d.city);
  const parts=[known&&known!==d.city?known:'',d.uf];
  return joined(...parts)|| (d.city?'IBGE '+d.city:'');
 };
 const cidadeCep=d=>[d.city,d.cep].filter(Boolean).join(' / ');
 function partyRows(caption,d){
  section([title(caption),c('CNPJ / CPF / NIF',d.doc),c('Indicador Municipal (Inscrição)',d.im),c('Telefone',d.tel)]);
  row([c('Nome / Nome Empresarial',d.name,2),c('Município / Sigla UF',municipio(d)),c('Código IBGE / CEP',cidadeCep(d))]);
  row([c('Endereço',d.address,2),c('E-mail',d.email,2)]);
 }
 // Cabeçalho institucional e identificação, com a chave na área esquerda e QR no lado direito.
 const headerH=36;
 pdf.rect(X,Y,W,headerH).fill(GRAY);
 pdf.image(LOGO,X+6,Y+5,{fit:[132,26],align:'left',valign:'center'});
 pdf.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('DANFSe v2.1',X+C,Y+5,{width:C*2,align:'center'});
 pdf.font('Helvetica-Bold').fontSize(9).text('Documento Auxiliar da NFS-e',X+C,Y+17,{width:C*2,align:'center'});
 pdf.font('Helvetica').fontSize(6.4).text('ESPELHO DO XML AUTORIZADO',X+C,Y+28,{width:C*2,align:'center'});
 pdf.font('Helvetica').fontSize(7.3).fillColor(INK).text('Município: '+[val(inf,'xLocEmi'),emit.uf].filter(Boolean).join(' - '),X+C*3+4,Y+3,{width:C-8,lineGap:0});
 pdf.font('Helvetica').fontSize(6.2).text('Ambiente gerador: '+label(val(inf,'ambGer'),{'1':'Sistema próprio municipal','2':'Emissor Nacional'}),X+C*3+4,Y+18,{width:C-8,lineGap:0});
 pdf.font('Helvetica').fontSize(6.2).text('Tipo de ambiente: Produção',X+C*3+4,Y+27,{width:C-8});
 y+=headerH;rule();
 const identY=y,iw=C*3,qrX=X+C*3;
 // A chave é um único bloco (inclusive quando a SEFIN fornece letras).
 labelText('CHAVE DE ACESSO DA NFS-e',X+4,y+3,iw-8,7);
 pdf.font('Helvetica').fontSize(8.8).fillColor(INK).text(key,X+4,y+13,{width:iw-8,lineBreak:false});
 pdf.link(X+4,y+11,iw-8,13,link);
 y+=25;
 const idrow=f=>{const h=drawFields(f,y,iw,X,20);y+=h;};
 const idc=(t,v,opts={})=>c(t,v,4/3,{labelSize:7,size:8.1,...opts});
 idrow([idc('NÚMERO DA NFS-e',numero),idc('COMPETÊNCIA DA NFS-e',dateComp),idc('DATA E HORA DA EMISSÃO DA NFS-e',date(val(inf,'dhProc')))]);
 idrow([idc('NÚMERO DA DPS',rps),idc('SÉRIE DA DPS',val(dps,'serie')),idc('DATA E HORA DA EMISSÃO DA DPS',date(val(dps,'dhEmi')))]);
 idrow([idc('EMITENTE DA NFS-e',label(val(dps,'tpEmit'),{'1':'Prestador','2':'Tomador','3':'Intermediário'}),{shade:true}),idc('SITUAÇÃO NA EMISSÃO',label(val(inf,'cStat'),{'100':'Autorizada'})),idc('FINALIDADE',label(val(dps,'finNFSe'),{'0':'NFS-e regular'}))]);
 const qrSide=47;pdf.image(qr,qrX+(C-qrSide)/2,identY+4,{width:qrSide,height:qrSide});
 pdf.font('Helvetica').fontSize(6).fillColor(INK).text('A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e.',qrX+4,identY+54,{width:C-8,align:'center',lineGap:0,link});
 y=Math.max(y,identY+87);
 partyRows('PRESTADOR / FORNECEDOR',p);
 row([c('Simples Nacional na Data de Competência',label(val(reg,'opSimpNac'),{'1':'Não optante','2':'MEI','3':'ME/EPP optante'})),c('Regime de Apuração Tributária pelo SN',label(val(reg,'regApTribSN'),{'1':'Tributos federais e ISSQN pelo Simples Nacional','2':'Tributos federais pelo SN; ISSQN fora do SN','3':'Tributos federais e ISSQN fora do SN'}),2),c('Regime de Apuração pelo SN para IBS/CBS',val(reg,'regApIBSCBSN'))],20);
 if(child(dps,'toma'))partyRows('TOMADOR / ADQUIRENTE',toma);else band('TOMADOR / ADQUIRENTE NÃO IDENTIFICADO NA NFS-e');
 if(val(dps,'indDest')==='0')band('O DESTINATÁRIO É O PRÓPRIO TOMADOR / ADQUIRENTE DA OPERAÇÃO');
 else if(child(dps,'dest'))partyRows('DESTINATÁRIO DA OPERAÇÃO',party(child(dps,'dest')));
 else band('DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
 if(child(dps,'interm'))partyRows('INTERMEDIÁRIO DA OPERAÇÃO',party(child(dps,'interm')));
 else band('INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
 section([title('SERVIÇO PRESTADO'),c('Código de Tributação Nacional / Municipal',[val(serv,'cServ/cTribNac'),val(serv,'cServ/cTribMun')].filter(Boolean).join(' / ')),c('Código da NBS',val(serv,'cServ/cNBS')),c('Local da Prestação / UF / País',joined(val(inf,'xLocPrestacao'),val(dps,'cLocEmi')===val(serv,'locPrest/cLocPrestacao')?emit.uf:''))]);
 paragraph('Descrição do Código de Tributação Nacional / Municipal',val(inf,'xTribMun')||val(inf,'xTribNac'),24);
 const atv=val(serv,'cServ/cAtvSN');if(atv)row([c('Código da Atividade do Simples Nacional',atv,4)]);
 paragraph('Descrição do Serviço',val(serv,'cServ/xDescServ'),54);
 section([title('TRIBUTAÇÃO MUNICIPAL (ISSQN)'),c('Tipo de Tributação do ISSQN',label(val(trib,'tribISSQN'),{'1':'Operação tributável','2':'Imunidade','3':'Exportação','4':'Não incidência'})),c('Município / UF de Incidência do ISSQN',joined(val(inf,'xLocIncid'),val(inf,'cLocIncid')===val(dps,'cLocEmi')?emit.uf:''),2)]);
 row([c('Regime Especial de Tributação do ISSQN',label(val(reg,'regEspTrib'),{'0':'Nenhum'})),c('Tipo de Imunidade',val(trib,'tpImunidade')),c('Suspensão da Exigibilidade do ISSQN',val(trib,'exigSusp/tpSusp')),c('Número do Processo de Suspensão',val(trib,'exigSusp/nProcesso'))]);
 row([c('Benefício Municipal',val(trib,'BM/nBM')),c('Cálculo do BM',money(among(vNF,'vBCBM','vBM'))),c('Total de Ajustes (Deduções / Reduções)',money(among(vNF,'vCalcDR','vDR'))),c('Desconto Incondicionado',money(among(v,'vDescCondIncond/vDescIncond','vDescIncond')))]);
 row([c('BC ISSQN',money(val(vNF,'vBC'))),c('Alíquota Aplicada',pct(rate)),c('Retenção do ISSQN',label(val(trib,'tpRetISSQN'),{'1':'Não retido','2':'Retido pelo tomador','3':'Retido pelo intermediário'})),c('ISSQN Apurado',money(val(vNF,'vISSQN')))]);
 section([title('TRIBUTAÇÃO FEDERAL (EXCETO CBS)'),c('IRRF',money(val(fed,'vRetIRRF'))),c('Contribuição Previdenciária - Retida',money(val(fed,'vRetCP'))),c('Contribuições Sociais - Retidas',money(among(vNF,'vRetCSLL','vRetPisCofins')||val(fed,'vRetCSLL')))]);
 if(val(dps,'dCompet').slice(0,4)<='2026')row([c('PIS - Débito Apuração Própria',money(val(fed,'piscofins/vPis'))),c('COFINS - Débito Apuração Própria',money(val(fed,'piscofins/vCofins'))),c('Descrição Contribuições Sociais - Retidas',val(fed,'piscofins/tpRetPisCofins'),2)]);
 const ibs=child(inf,'IBSCBS'),declIbs=child(dps,'IBSCBS'),ibsTotals=child(ibs,'totCIBS'),ib=child(ibsTotals,'gIBS'),cb=child(ibsTotals,'gCBS');
 if(!ibs&&!declIbs){
  section([title('TRIBUTAÇÃO IBS / CBS'),c('Grupo IBS/CBS','Não informado no XML da NFS-e',3)]);
 }else{
  section([title('TRIBUTAÇÃO IBS / CBS'),c('CST / Classificação Tributária',joined(val(declIbs,'valores/trib/gIBSCBS/CST'),val(declIbs,'valores/trib/gIBSCBS/cClassTrib'))),c('Indicador da Operação',val(declIbs,'cIndOp'),2)]);
  row([c('Ajustes da Base de Cálculo',money(val(ibs,'valores/vAjusteBC'))),c('Base de Cálculo Após Ajustes',money(val(ibs,'valores/vBC'))),c('Valor Total Apurado - IBS',money(val(ib,'vIBSTot'))),c('Valor Total Apurado - CBS',money(val(cb,'vCBS')))]);
 }
 if(child(ibsTotals,'gTribSN')){
  const g=child(ibsTotals,'gTribSN');
  section([title('SIMPLES NACIONAL'),c('Receita Bruta no Simples Nacional',money(val(ibs,'valores/vReceitaBrutaSN')),3)]);
  row([c('Alíquota Total do IBS no SN',pct(val(g,'pIBSSN'))),c('Valor Apurado do IBS no SN',money(val(g,'vIBSSN'))),c('Alíquota da CBS no SN',pct(val(g,'pCBSSN'))),c('Valor Apurado da CBS no SN',money(val(g,'vCBSSN')))]);
 }
 section([title('VALOR TOTAL DA NFS-e'),c('VALOR DA OPERAÇÃO / SERVIÇO',money(val(v,'vServPrest/vServ'))),c('Desconto Incondicionado',money(among(v,'vDescCondIncond/vDescIncond','vDescIncond'))),c('Desconto Condicionado',money(among(v,'vDescCondIncond/vDescCond','vDescCond')))]);
 const ibsValue=val(ib,'vIBSTot'),cbsValue=val(cb,'vCBS');
 const combinedIbs=ibsValue&&cbsValue&&Number.isFinite(Number(ibsValue)+Number(cbsValue))?String(Number(ibsValue)+Number(cbsValue)):'';
 row([c('Total das Retenções (ISSQN / Federais)',money(val(vNF,'vTotalRet'))),c('VALOR LÍQUIDO DA NFS-e',money(val(vNF,'vLiq'))),c('Total do IBS/CBS',money(combinedIbs)),c('VALOR LÍQUIDO DA NFS-e + IBS/CBS',money(val(ibsTotals,'vTotNF')||(!declIbs?val(vNF,'vLiq'):'')),1,{shade:true})],22);
 rule();need(18);pdf.rect(X+1,y+1,C-2,12).fill(GRAY);labelText('INFORMAÇÕES COMPLEMENTARES',X+4,y+3,W-8,7);y+=15;
 const infComp=val(serv,'infoCompl/xInfComp');
 if(infComp)paragraph('Informações complementares do contribuinte',infComp,24);
 const estimates=[['Federais',pct(val(total,'pTotTrib/pTotTribFed'))||money(val(total,'vTotTrib/vTotTribFed'))],['Estaduais',pct(val(total,'pTotTrib/pTotTribEst'))||money(val(total,'vTotTrib/vTotTribEst'))],['Municipais',pct(val(total,'pTotTrib/pTotTribMun'))||money(val(total,'vTotTrib/vTotTribMun'))]].filter(x=>x[1]).map(([k,v])=>k+': '+v).join(' | ');
 paragraph('Totais Aproximados dos Tributos (Lei nº 12.741/2012)',estimates||pct(val(total,'pTotTribSN')),22);
 // O documento local não confirma eventos posteriores; a consulta oficial permanece acessível.
 const footer=B-23;need(13);
 if(y>footer-2)reject('O conteúdo excede o espaço do formulário.');
 pdf.moveTo(X,footer).lineTo(X+W,footer).lineWidth(0.5).strokeColor(INK).stroke();
 pdf.font('Helvetica').fontSize(7).fillColor(INK).text('Espelho gerado a partir do XML autorizado. Consulte o Portal Nacional para verificar a situação atual e baixar o DANFSe.',X+4,footer+3,{width:W-8,link});
 pdf.rect(X,Y,W,B-Y).lineWidth(1).strokeColor(INK).stroke();
 pdf.end();
 return {buffer:await completed,numero,key};
}

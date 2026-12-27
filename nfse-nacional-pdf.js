import PDFDocument from 'pdfkit';
import bwipjs from 'bwip-js';
import { DOMParser } from '@xmldom/xmldom';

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
 const colors={ink:'#15212d',sub:'#4b5563',stroke:'#bcc3ca',head:'#eef0f2'};
 const pdf=new PDFDocument({size:'A4',margin:19,info:{Title:'NFS-e '+numero+' - Espelho do XML autorizado',Author:'BRCONDOS Financeiro'}});
 const chunks=[];const completed=new Promise((resolve,reject)=>{pdf.on('data',c=>chunks.push(c));pdf.on('end',()=>resolve(Buffer.concat(chunks)));pdf.on('error',reject);});
 const x=19,W=pdf.page.width-38,bottom=pdf.page.height-19;let y=19;
 function ensure(h){if(y+h>bottom-8)reject('O conteúdo excede uma página. Consulte o DANFSe no Portal Nacional.');}
 function section(title){
  ensure(18);pdf.rect(x,y,W,16).fill(colors.head);pdf.font('Helvetica-Bold').fontSize(8).fillColor(colors.ink).text(title,x+6,y+4,{width:W-12,lineBreak:false});y+=18;
 }
 function rows(fields,n=3){
  for(let i=0;i<fields.length;i+=n){
   const items=fields.slice(i,i+n),cw=W/n;let h=27;
   for(let j=0;j<items.length;j++){const value=clean(items[j][1])||'—';pdf.font('Helvetica').fontSize(9);h=Math.max(h,18+pdf.heightOfString(value,{width:cw-12,lineGap:1}));}
   ensure(h);for(let j=0;j<items.length;j++){const [caption,value]=items[j],xx=x+j*cw;pdf.font('Helvetica-Bold').fontSize(7).fillColor(colors.sub).text(caption,xx+6,y+2,{width:cw-12});pdf.font('Helvetica').fontSize(9).fillColor(colors.ink).text(clean(value)||'—',xx+6,y+11,{width:cw-12,lineGap:1});}
   pdf.moveTo(x,y+h).lineTo(x+W,y+h).lineWidth(0.4).strokeColor(colors.stroke).stroke();y+=h+1;
  }
 }
 function paragraph(caption,content){
  if(!content)return;
  pdf.font('Helvetica').fontSize(9);const h=Math.max(29,19+pdf.heightOfString(content,{width:W-12,lineGap:1}));ensure(h);
  pdf.font('Helvetica-Bold').fontSize(7).fillColor(colors.sub).text(caption,x+6,y+3,{width:W-12});pdf.font('Helvetica').fontSize(9).fillColor(colors.ink).text(content,x+6,y+13,{width:W-12,lineGap:1});y+=h;
 }
 function partyBlock(title,data){
  section(title);
  rows([['Nome / razão social',data.name],['CNPJ / CPF / NIF',data.doc],['Inscrição municipal',data.im]],3);
  rows([['Endereço',data.address],['Município / UF / CEP',joined(mapCity(data.city),data.uf,data.cep)],['Telefone / e-mail',joined(data.tel,data.email)]],3);
 }
 pdf.rect(x,y,W,64).fill(colors.head);
 pdf.font('Helvetica-Bold').fontSize(15).fillColor(colors.ink).text('NOTA FISCAL DE SERVIÇO ELETRÔNICA',x+8,y+8,{width:W-88});
 pdf.font('Helvetica').fontSize(9).fillColor(colors.sub).text('Espelho do XML autorizado • NFS-e '+numero,x+8,y+29,{width:W-88});
 pdf.font('Helvetica').fontSize(8).text('DANFSe do Portal Nacional e situação atual: consulte o QR Code.',x+8,y+43,{width:W-88});
 pdf.image(qr,x+W-60,y+5,{width:54,height:54});
 y+=66;
 paragraph('CHAVE DE ACESSO',key);
 pdf.link(x+6,y-17,W-12,15,link);
 rows([['NFS-e',numero],['Competência',date(val(dps,'dCompet'))],['Emissão da NFS-e',date(val(inf,'dhProc'))],['DPS',rps],['Série da DPS',val(dps,'serie')],['Emissão da DPS',date(val(dps,'dhEmi'))]],3);
 partyBlock('PRESTADOR / FORNECEDOR',p);
 rows([['Simples Nacional',label(val(reg,'opSimpNac'),{'1':'Não optante','2':'MEI','3':'ME/EPP optante'})],['Regime de apuração no Simples',label(val(reg,'regApTribSN'),{'1':'Tributos federais e ISSQN no Simples Nacional','2':'Tributos federais no SN e ISSQN fora do SN','3':'Tributos federais e ISSQN fora do SN'})],['Regime especial de tributação',label(val(reg,'regEspTrib'),{'0':'Nenhum'})]],3);
 partyBlock('TOMADOR / ADQUIRENTE',toma);
 section('SERVIÇO PRESTADO');
 rows([['Código nacional / municipal',joined(val(serv,'cServ/cTribNac'),val(serv,'cServ/cTribMun'))],['Código NBS',val(serv,'cServ/cNBS')],['Local da prestação',val(inf,'xLocPrestacao')]],3);
 paragraph('Descrição da tributação',val(inf,'xTribMun')||val(inf,'xTribNac'));
 paragraph('Discriminação do serviço',val(serv,'cServ/xDescServ'));
 section('TRIBUTAÇÃO MUNICIPAL / FEDERAL');
 rows([['ISSQN',label(val(trib,'tribISSQN'),{'1':'Operação tributável','2':'Imunidade','3':'Exportação','4':'Não incidência'})],['Retenção do ISSQN',label(val(trib,'tpRetISSQN'),{'1':'Não retido','2':'Retido pelo tomador','3':'Retido pelo intermediário'})],['Município de incidência',val(inf,'xLocIncid')]],3);
 rows([['Base de cálculo ISSQN',money(val(vNF,'vBC'))],['Alíquota',pct(rate)],['ISSQN apurado',money(val(vNF,'vISSQN'))]],3);
 const federal=[['IRRF',money(val(fed,'vRetIRRF'))],['Contribuição previdenciária',money(val(fed,'vRetCP'))],['CSLL retida',money(val(fed,'vRetCSLL'))]];
 if(federal.some(x=>x[1]))rows(federal,3);
 section('VALOR TOTAL DA NFS-e');
 rows([['Valor dos serviços',money(val(v,'vServPrest/vServ'))],['Total das retenções',money(val(vNF,'vTotalRet'))],['Valor líquido da NFS-e',money(val(vNF,'vLiq'))]],3);
 section('INFORMAÇÕES COMPLEMENTARES');
 const estimates=[['Federal',pct(val(total,'pTotTrib/pTotTribFed'))||money(val(total,'vTotTrib/vTotTribFed'))],['Estadual',pct(val(total,'pTotTrib/pTotTribEst'))||money(val(total,'vTotTrib/vTotTribEst'))],['Municipal',pct(val(total,'pTotTrib/pTotTribMun'))||money(val(total,'vTotTrib/vTotTribMun'))]].filter(x=>x[1]).map(([k,v])=>k+': '+v).join(' | ');
 paragraph('Totais aproximados dos tributos',estimates||pct(val(total,'pTotTribSN')));
 paragraph('Informações complementares',val(serv,'infoCompl/xInfComp'));
 pdf.font('Helvetica').fontSize(7).fillColor(colors.sub).text('O XML autorizado é o documento fiscal eletrônico. Verifique a autenticidade e obtenha o DANFSe no Portal Nacional.',x+6,y+3,{width:W-12,link});
 pdf.rect(x,19,W,y+20-19).lineWidth(0.8).strokeColor(colors.stroke).stroke();
 pdf.end();
 return {buffer:await completed,numero,key};
}

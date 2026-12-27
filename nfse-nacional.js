import fs from 'node:fs';
import https from 'node:https';
import { gzipSync, gunzipSync } from 'node:zlib';
import forge from 'node-forge';
import { SignedXml } from 'xml-crypto';
import { DOMParser } from '@xmldom/xmldom';
import { config } from './config.js';

// Sefin Nacional: a integração GISS histórica permanece inalterada.
// Nenhuma emissão nacional é liberada enquanto os campos fiscais não forem configurados.
const trim=(v)=>String(v??'').trim();
const digits=(v)=>trim(v).replace(/\D/g,'');
const nationalKey=(v)=>trim(v).replace(/^NFS(?=[A-Z0-9]{50}$)/i,'').toUpperCase();
const validNationalKey=v=>/^[A-Z0-9]{50}$/.test(nationalKey(v));
const env=(name,def='')=>trim(process.env[name]??def);
const xml=(v)=>trim(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const tag=(name,value)=>trim(value)?'<'+name+'>'+xml(value)+'</'+name+'>':'';
const urlBase=()=>env('NFSE_NACIONAL_ENV','homologacao')==='producao'?'https://sefin.nfse.gov.br/v2':'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional';
const docNamespace='http://www.sped.fazenda.gov.br/nfse';
const dsNamespace='http://www.w3.org/2000/09/xmldsig#';
const cryptoAlgo={
 canonical:'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
 signature:'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
 digest:'http://www.w3.org/2001/04/xmlenc#sha256',
 enveloped:dsNamespace+'enveloped-signature'
};
function fail(message,status=400,details){const e=new Error(message);e.status=status;if(details)e.details=details;throw e;}
function settings(){
 return {
  environment:env('NFSE_NACIONAL_ENV','homologacao'),
  enabled:env('NFSE_NACIONAL_ENABLED','0')==='1',
  serie:env('NFSE_NACIONAL_SERIE','00001'),
  cLocEmi:digits(env('GISS_CODIGO_MUNICIPIO')),
  cnpj:digits(env('GISS_CNPJ')),
  im:env('GISS_INSCRICAO_MUNICIPAL'),
  informarIm:env('NFSE_NACIONAL_INFORMAR_IM','0')==='1',
  cTribNac:digits(env('NFSE_NACIONAL_CTRIBNAC')),
  cTribMun:digits(env('NFSE_NACIONAL_CTRIBMUN')),
  cNBS:digits(env('NFSE_NACIONAL_NBS')||env('GISS_CODIGO_NBS')),
  opSimpNac:env('NFSE_NACIONAL_OP_SIMP_NAC'),
  regApTribSN:env('NFSE_NACIONAL_REG_AP_TRIB_SN'),
  regEspTrib:env('NFSE_NACIONAL_REG_ESP_TRIB','0'),
  tribISSQN:env('NFSE_NACIONAL_TRIB_ISSQN','1'),
  tpRetISSQN:env('NFSE_NACIONAL_TP_RET_ISSQN','1'),
  indTotTrib:env('NFSE_NACIONAL_IND_TOT_TRIB','0'),
  cIndOp:digits(env('NFSE_NACIONAL_CINDOP')||env('GISS_INDOP')),
  cst:digits(env('NFSE_NACIONAL_CST')||env('GISS_CST_IBSCBS')),
  cClassTrib:digits(env('NFSE_NACIONAL_CCLASSTRIB')||env('GISS_CLASS_TRIB_IBSCBS')),
  indDest:env('NFSE_NACIONAL_IND_DEST','0'),
  finNFSe:env('NFSE_NACIONAL_FIN_NFSE','0')
 };
}
function omissions(s){
 const missing=[];
 if(!['homologacao','producao'].includes(s.environment))missing.push('NFSE_NACIONAL_ENV: homologacao/producao');
 if(!/^\d{5}$/.test(s.serie)||Number(s.serie)<1||Number(s.serie)>49999)missing.push('NFSE_NACIONAL_SERIE (00001 a 49999)');
 if(!/^\d{7}$/.test(s.cLocEmi))missing.push('GISS_CODIGO_MUNICIPIO');
 if(!/^\d{14}$/.test(s.cnpj))missing.push('GISS_CNPJ');
 if(s.informarIm&&!s.im)missing.push('GISS_INSCRICAO_MUNICIPAL');
 if(!/^\d{6}$/.test(s.cTribNac))missing.push('NFSE_NACIONAL_CTRIBNAC');
 if(!/^\d{3}$/.test(s.cTribMun))missing.push('NFSE_NACIONAL_CTRIBMUN');
 if(!/^\d{9}$/.test(s.cNBS))missing.push('NFSE_NACIONAL_NBS');
 if(!['1','2','3','4'].includes(s.opSimpNac))missing.push('NFSE_NACIONAL_OP_SIMP_NAC');
 if(s.opSimpNac==='3'&&!['1','2','3'].includes(s.regApTribSN))missing.push('NFSE_NACIONAL_REG_AP_TRIB_SN');
 if(!/^[0-9]$/.test(s.regEspTrib))missing.push('NFSE_NACIONAL_REG_ESP_TRIB');
 if(!/^[12]$/.test(s.tribISSQN))missing.push('NFSE_NACIONAL_TRIB_ISSQN');
 if(!/^[123]$/.test(s.tpRetISSQN))missing.push('NFSE_NACIONAL_TP_RET_ISSQN');
 if(!config.giss.certPfxPath||!fs.existsSync(config.giss.certPfxPath))missing.push('certificado A1 do prestador');
 if(!config.giss.certPassword)missing.push('senha do certificado A1');
 return missing;
}
export function nationalHealth(){
 const s=settings(),missing=omissions(s);
 return {
  provider:'Sefin Nacional',environment:s.environment,
  url:urlBase(),configured:missing.length===0,enabled:s.enabled,
  ready:s.enabled&&missing.length===0&&s.environment==='producao',
  certificadoEncontrado:!!config.giss.certPfxPath&&fs.existsSync(config.giss.certPfxPath),
  missing,
  blockingMessage:!s.enabled?'Transmissão nacional ainda não habilitada: aguardando validação fiscal e homologação.':missing.length?'Faltam parâmetros para emissão nacional.':s.environment!=='producao'?'Emissão real exige ambiente de produção.':''
 };
}
function certificate(){
 const p=config.giss.certPfxPath;
 if(!p||!fs.existsSync(p))fail('Certificado digital A1 não encontrado.',400);
 let p12;
 try{
  const raw=fs.readFileSync(p);
  p12=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(raw.toString('binary'))),false,config.giss.certPassword);
 }catch(e){fail('Certificado digital não pôde ser aberto.',400);}
 const keyBags=[
  ...(p12.getBags({bagType:forge.pki.oids.pkcs8ShroudedKeyBag})[forge.pki.oids.pkcs8ShroudedKeyBag]||[]),
  ...(p12.getBags({bagType:forge.pki.oids.keyBag})[forge.pki.oids.keyBag]||[])
 ];
 const certBags=p12.getBags({bagType:forge.pki.oids.certBag})[forge.pki.oids.certBag]||[];
 if(!keyBags[0]?.key||!certBags[0]?.cert)fail('Certificado A1 sem chave privada e certificado utilizáveis.',400);
 return {pfx:fs.readFileSync(p),key:forge.pki.privateKeyToPem(keyBags[0].key),cert:forge.pki.certificateToPem(certBags[0].cert)};
}
function http(method,path,body,options={}){
 if(options.anonymous&&(method!=='GET'||path!=='/docs/index'))fail('Diagnóstico anônimo limitado a GET /docs/index');
 const pfx=options.anonymous?null:certificate().pfx;
 const u=new URL((options.baseUrl||urlBase())+path);
 const timeoutMs=Number(options.timeoutMs||20000);
 return new Promise((resolve,reject)=>{
  let phase='inicio';const events=[];
  const mark=p=>{phase=p;events.push(p)};
  const req=https.request({
   protocol:u.protocol,hostname:u.hostname,port:443,path:u.pathname+u.search,method,
   family:options.family===6?6:4,...(pfx?{pfx,passphrase:config.giss.certPassword}:{}),
   minVersion:'TLSv1.2',rejectUnauthorized:true,timeout:timeoutMs,
   signal:AbortSignal.timeout(timeoutMs+2000),
   headers:{Accept:'application/json','User-Agent':'BRCONDOS-Financeiro/2.0',
    ...(body?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}:{})}
  },response=>{
   mark('http-respondeu');
   const chunks=[];let size=0;
   response.on('data',b=>{size+=b.length;if(size<5_000_000)chunks.push(b);else req.destroy(new Error('Resposta muito grande'));});
   response.on('end',()=>{
    const content=Buffer.concat(chunks).toString('utf8');
    let data;try{data=JSON.parse(content);}catch{data={mensagem:content.slice(0,600)};}
    resolve({status:response.statusCode||0,data});
   });
  });
  req.on('socket',socket=>{
   mark('socket');
   socket.on('lookup',err=>mark(err?'dns-erro':'dns-ok'));
   socket.on('connect',()=>mark('tcp-ok'));
   socket.on('secureConnect',()=>mark('tls-ok'));
  });
  req.on('timeout',()=>req.destroy(Object.assign(new Error(method==='POST'?'Timeout na transmissão: conferir DPS antes de reenviar':'Timeout em consulta somente leitura; nenhuma DPS transmitida'),{status:504,ambiguous:method==='POST'})));
  req.on('error',e=>{e.networkPhase=phase;e.networkEvents=events.slice(0,12);reject(e)});
  if(body)req.write(body);
  req.end();
 });
}
export async function testNationalConnection(){
 const status=nationalHealth();
 if(!status.certificadoEncontrado)fail('Certificado A1 não disponível.',400);
 const prodV1='https://sefin.nfse.gov.br/SefinNacional';
 const prodV2='https://sefin.nfse.gov.br/v2';
 const restricted='https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional';
 const adnBase=status.environment==='producao'?'https://adn.nfse.gov.br/parametrizacao':'https://adn.producaorestrita.nfse.gov.br/parametrizacao';
 const testKey=nationalKey(env('NFSE_NACIONAL_TEST_KEY'));
 const knownKey=validNationalKey(testKey);
 const probes=[
  {label:'SEFIN produção v1.01 com A1',baseUrl:prodV1,path:knownKey?'/nfse/'+testKey:'/docs/index',kind:knownKey?'nfse':'docs'},
  {label:'SEFIN produção v1.02 com A1',baseUrl:prodV2,path:knownKey?'/nfse/'+testKey:'/docs/index',kind:knownKey?'nfse':'docs'},
  {label:'SEFIN produção IPv4 sem A1',baseUrl:prodV1,path:'/docs/index',anonymous:true},
  {label:'SEFIN restrita com A1',baseUrl:restricted,path:'/docs/index'},
  {label:'SEFIN restrita IPv4 sem A1',baseUrl:restricted,path:'/docs/index',anonymous:true},
  {label:'ADN parâmetros municipais',baseUrl:adnBase,path:'/'+settings().cLocEmi+'/convenio'}
 ];
 if(knownKey)probes.push({label:'ADN eventos de uma nota já emitida',baseUrl:'https://adn.nfse.gov.br/contribuintes',path:'/NFSe/'+testKey+'/Eventos',kind:'events'});
 // Somente GET: nenhuma DPS criada ou transmitida. Não registrar chaves nem XML fiscais nos logs.
 const settled=await Promise.allSettled(probes.map(p=>http('GET',p.path,null,{baseUrl:p.baseUrl,anonymous:p.anonymous,timeoutMs:14000})));
 const results=settled.map((result,index)=>{
  const p=probes[index],system=p.label;
  if(result.status==='rejected'){
   const e=result.reason;
   return {system,connected:false,reachable:false,code:String(e?.code||''),phase:String(e?.networkPhase||''),events:e?.networkEvents||[],error:String(e?.message||'Falha').replace(/\d{30,}/g,'[identificador]').slice(0,220)};
  }
  const r=result.value,code=Number(r.status||0),connected=code>=200&&code<300;
  const out={system,reachable:code>0,connected,httpStatus:code};
  if(p.kind==='nfse'){
   out.documentoConfirmado=connected&&!!r.data?.nfseXmlGZipB64;
   if(out.documentoConfirmado){
    try{
     const body=expandXml(r.data.nfseXmlGZipB64);
     out.parametrosDps=Object.fromEntries(['cTribNac','cTribMun','cNBS','opSimpNac','regApTribSN','tpRetISSQN','tribISSQN','indTotTrib','pTotTribSN','regApIBSCBSN','cAtvSN'].map(k=>[k,extractValue(body,k)]).filter(([,v])=>v));
    }catch{out.documentoConfirmado=false;}
   }
  }
  if(p.kind==='events')out.consultaEventos=connected;
  return out;
 });
 const sefinProbes={producaoV1:results[0],producaoV2:results[1],producaoAnonima:results[2],restrita:results[3],restritaAnonima:results[4]};
 const sefin=status.environment==='producao'?results[1]:results[3];
 let pdfProbe=null;
 if(knownKey){
  try{
   const check=await consultNationalNfse(testKey);
   pdfProbe={xmlConfirmado:!!check.xml,keyValida:check.chaveAcesso===testKey};
   try{
    const {gerarEspelhoNfseNacional}=await import('./nfse-nacional-pdf.js');
    const pdf=await gerarEspelhoNfseNacional({xml:check.xml,expectedKey:testKey,expectedNumber:check.numero});
    pdfProbe.espelho={valid:pdf.buffer.subarray(0,5).toString()==='%PDF-',bytes:pdf.buffer.length,pages:(pdf.buffer.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,numeroConfere:pdf.numero===check.numero};
    // Amostra sintética exclusivamente de diagnóstico visual; nenhum XML fiscal ou chave real nos logs.
    if(env('NFSE_NACIONAL_LAYOUT_SAMPLE','0')==='1'){
      const mockXml="<NFSe xmlns=\"http://www.sped.fazenda.gov.br/nfse\" versao=\"1.02\"><infNFSe Id=\"NFS00000000000000000000000000000000000000000000000000\"><xLocEmi>São José do Rio Preto</xLocEmi><xLocPrestacao>São José do Rio Preto</xLocPrestacao><nNFSe>999999</nNFSe><cLocIncid>3549805</cLocIncid><xLocIncid>São José do Rio Preto</xLocIncid><xTribNac>Administração em geral, inclusive de bens e negócios de terceiros.</xTribNac><xTribMun>Administração de condomínios</xTribMun><ambGer>2</ambGer><cStat>100</cStat><dhProc>2026-12-27T11:30:20-03:00</dhProc><emit><CNPJ>00000000000000</CNPJ><xNome>EMPRESA FICTÍCIA - APENAS PARA TESTE DE LAYOUT</xNome><enderNac><xLgr>Rua Exemplo para conferência visual</xLgr><nro>1234</nro><xBairro>Centro</xBairro><cMun>3549805</cMun><UF>SP</UF><CEP>00000000</CEP></enderNac><fone>00000000000</fone><email>teste@example.invalid</email></emit><valores><vLiq>3888.00</vLiq></valores><DPS><infDPS><tpAmb>1</tpAmb><dhEmi>2026-12-27T11:30:10-03:00</dhEmi><serie>00001</serie><nDPS>999999</nDPS><dCompet>2026-12-27</dCompet><tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>3549805</cLocEmi><prest><CNPJ>00000000000000</CNPJ><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest><toma><CNPJ>00000000000000</CNPJ><xNome>CONDOMÍNIO RESIDENCIAL FICTÍCIO PARA TESTE DO FORMULÁRIO</xNome><end><endNac><cMun>3549805</cMun><CEP>00000000</CEP></endNac><xLgr>Avenida Fictícia das Palmeiras para teste da impressão</xLgr><nro>123</nro><xBairro>Jardim Exemplo</xBairro><xCpl>Bloco A</xCpl></end></toma><indDest>0</indDest><serv><locPrest><cLocPrestacao>3549805</cLocPrestacao></locPrest><cServ><cTribNac>171201</cTribNac><cTribMun>001</cTribMun><cNBS>110011100</cNBS><xDescServ>AMOSTRA FICTÍCIA PARA CONFERÊNCIA DO LAYOUT. SEM VALIDADE FISCAL. NÃO É UMA NOTA EMITIDA.</xDescServ></cServ></serv><valores><vServPrest><vServ>3888.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><pTotTrib><pTotTribFed>13.45</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>4.07</pTotTribMun></pTotTrib></totTrib></trib></valores></infDPS></DPS></infNFSe></NFSe>";
      const sample=await gerarEspelhoNfseNacional({xml:mockXml,expectedKey:'00000000000000000000000000000000000000000000000000',expectedNumber:'999999',expectedRps:'999999'});
      const encoded=sample.buffer.toString('base64'),partSize=1800;
      for(let i=0;i<encoded.length;i+=partSize)console.log('DANFSE_LAYOUT_SAMPLE '+String(i/partSize).padStart(3,'0')+' '+encoded.slice(i,i+partSize));
      pdfProbe.layoutSample={bytes:sample.buffer.length,parts:Math.ceil(encoded.length/partSize)};
    }
   }catch(e){pdfProbe.espelho={valid:false,error:String(e.message)};}
   for(const [label,url] of [['portal','https://www.nfse.gov.br/EmissorNacional/Notas/Download/DANFSe/'+testKey],['consulta','https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave='+testKey]]){
    try{
     const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Accept:'application/pdf,text/html,*/*'}});
     pdfProbe[label]={status:res.status,contentType:res.headers.get('content-type')||'',redirect:!!res.headers.get('location')};
     await res.body?.cancel();
    }catch(e){pdfProbe[label]={error:String(e.message)};}
   }
  }catch(e){pdfProbe={xmlConfirmado:false,error:String(e.message)};}
 }
 // Confere o formato e a resposta do endpoint de DPS sem enviar uma nota.
 let dpsProbe;
 try{
  const lookup=await consultNationalDps(dpsIdentity(settings(),String(Date.now())));
  dpsProbe={valid:true,httpStatus:lookup.httpStatus,found:lookup.found,codigo:lookup.codigo||null};
  if(!lookup.found){
   try{
    const clock=nationalIssueTime(lookup);
    dpsProbe.clock={valid:true,skewMs:clock.clockSkewMs,portal:lookup.dataHoraProcessamento,dhEmi:localTime(clock.issuedAt)};
   }catch(e){dpsProbe.clock={valid:false,error:e.message};}
  }
 }catch(e){
  dpsProbe={valid:false,error:String(e?.message||e),codigo:e?.details?.erro?.codigo||e?.details?.erros?.[0]?.codigo||null};
 }
 return {provider:'Sefin Nacional',environment:status.environment,configured:status.configured,
  enabled:status.enabled,missing:status.missing,connected:sefin.connected,reachable:sefin.reachable,
  httpStatus:sefin.httpStatus||0,testOnly:true,transmitted:false,
  sefin,parametros:results[5],sefinProbes,adnEventos:results[6]||null,dpsProbe,pdfProbe,
  message:'Diagnóstico apenas leitura: nenhuma DPS enviada.'};
}
function localTime(at=Date.now()){
 const d=new Date(at);
 const p=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d);
 return p.replace(' ','T')+'-03:00';
}
// Hora oficial retornada pela consulta da SEFIN. Nunca transmite com relógio futuro.
function nationalIssueTime(lookup,localNow=Date.now()){
 const reported=trim(lookup?.dataHoraProcessamento);
 const remote=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(reported)?Date.parse(reported):NaN;
 if(!Number.isFinite(remote)||Math.abs(localNow-remote)>300000)fail('Horário oficial da SEFIN indisponível ou divergente; aguarde e tente novamente.',502);
 // Margem de dez segundos para pequenas divergências entre servidores da SEFIN.
 const issuedAt=Math.min(remote,localNow)-10000;
 if(localTime(issuedAt).slice(0,10)!==localTime(localNow).slice(0,10))fail('Aguarde alguns segundos após a virada do dia para emitir.',409);
 return {issuedAt,clockSkewMs:localNow-remote};
}
function dpsIdentity(s,nDPS){
 return 'DPS'+s.cLocEmi+(s.cnpj.length===11?'1':'2')+s.cnpj.padStart(14,'0')+s.serie+nDPS.padStart(15,'0');
}
function tomadorXml(t){
 if(!t||typeof t!=='object')fail('Dados do tomador ausentes.');
 const doc=digits(t.documento);
 if(![11,14].includes(doc.length)||!trim(t.nome))fail('Tomador sem CPF/CNPJ ou nome válido.');
 const cMun=digits(t.codigoMunicipio),cep=digits(t.cep);
 if(!/^\d{7}$/.test(cMun)||!/^\d{8}$/.test(cep)||!trim(t.endereco)||!trim(t.numero)||!trim(t.bairro)){
  fail('Complete endereço, número, bairro, CEP e município IBGE do tomador.');
 }
 return '<toma>'+tag(doc.length===14?'CNPJ':'CPF',doc)+tag('xNome',t.nome)+
 '<end><endNac>'+tag('cMun',cMun)+tag('CEP',cep)+'</endNac>'+
 tag('xLgr',t.endereco)+tag('nro',t.numero)+tag('xCpl',t.complemento)+tag('xBairro',t.bairro)+'</end>'+
 (trim(t.email)?'<email>'+xml(t.email)+'</email>':'')+'</toma>';
}
function buildXml(payload,s,issuedAt=Date.now()){
 const nDPS=digits(payload.numeroRps),competencia=trim(payload.competencia);
 const valor=Number(payload.valor),aliquota=Number(payload.aliquotaPct);
 if(!nDPS||nDPS.length>15)fail('Número da DPS deve ser numérico, entre 1 e 15 dígitos.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(competencia))fail('Data da competência da DPS inválida.');
 if(competencia<'2026-11-01')fail('Competências até outubro/2026 devem permanecer no histórico GISS. Emissão nacional somente a partir de novembro/2026.',409);
 const now=localTime(issuedAt);
 if(competencia>now.slice(0,10))fail('Competência futura não permitida.');
 if(!Number.isFinite(valor)||valor<=0||!Number.isFinite(aliquota)||aliquota<0||aliquota>100)fail('Valor ou alíquota inválidos.');
 if(!trim(payload.discriminacao))fail('Descrição do serviço obrigatória.');
 const id=dpsIdentity(s,nDPS);
 const reg='<regTrib>'+tag('opSimpNac',s.opSimpNac)+(s.opSimpNac==='3'?tag('regApTribSN',s.regApTribSN):'')+tag('regEspTrib',s.regEspTrib)+'</regTrib>';
 const prest='<prest>'+tag('CNPJ',s.cnpj)+(s.informarIm?tag('IM',s.im):'')+reg+'</prest>';
 const serv='<serv><locPrest>'+tag('cLocPrestacao',s.cLocEmi)+'</locPrest><cServ>'+tag('cTribNac',s.cTribNac)+tag('cTribMun',s.cTribMun)+tag('cNBS',s.cNBS)+tag('xDescServ',payload.discriminacao)+'</cServ></serv>';
 // Em 2026 a COMARC (ME/EPP, ISS no DAS) não precisa preencher IBSCBS.
 const omitIbs2026=s.opSimpNac==='3'&&competencia<'2027-01-01'&&env('NFSE_NACIONAL_IBSCBS_ENABLED','0')!=='1';
 const ibs=(!omitIbs2026&&s.cIndOp&&s.cst&&s.cClassTrib)?'<IBSCBS>'+tag('cIndOp',s.cIndOp)+
 '<valores><trib><gIBSCBS>'+tag('CST',s.cst)+tag('cClassTrib',s.cClassTrib)+'</gIBSCBS></trib></valores></IBSCBS>':'';
 const pct=[env('NFSE_NACIONAL_PTOT_FED'),env('NFSE_NACIONAL_PTOT_EST'),env('NFSE_NACIONAL_PTOT_MUN')];
 const informed=pct.every(v=>v!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100);
 const totTrib=informed?'<pTotTrib>'+tag('pTotTribFed',Number(pct[0]).toFixed(2))+tag('pTotTribEst',Number(pct[1]).toFixed(2))+tag('pTotTribMun',Number(pct[2]).toFixed(2))+'</pTotTrib>':tag('indTotTrib',s.indTotTrib);
 const trib='<trib><tribMun>'+tag('tribISSQN',s.tribISSQN)+tag('tpRetISSQN',s.tpRetISSQN)+((s.tribISSQN==='1'&&aliquota>0&&!(s.opSimpNac==='3'&&s.regApTribSN==='1'))?tag('pAliq',aliquota.toFixed(2)):'')+'</tribMun><totTrib>'+totTrib+'</totTrib></trib>';
 const xmlText='<?xml version="1.0" encoding="UTF-8"?>'+
 '<DPS xmlns="'+docNamespace+'" versao="1.02"><infDPS Id="'+id+'">'+
 tag('tpAmb',s.environment==='producao'?'1':'2')+tag('dhEmi',now)+tag('verAplic','BRCONDOS-2.0')+
 tag('serie',s.serie)+tag('nDPS',nDPS)+tag('dCompet',competencia)+tag('tpEmit','1')+tag('finNFSe','0')+
 tag('cLocEmi',s.cLocEmi)+prest+tomadorXml(payload.tomador)+tag('indDest','0')+serv+
 '<valores><vServPrest>'+tag('vServ',valor.toFixed(2))+'</vServPrest>'+trib+'</valores>'+ibs+
 '</infDPS></DPS>';
 return {id,xmlText};
}
function signedDps(xmlText,id){
 const c=certificate();
 const s=new SignedXml({
  privateKey:c.key,publicCert:c.cert,
  signatureAlgorithm:cryptoAlgo.signature,canonicalizationAlgorithm:cryptoAlgo.canonical,
  getKeyInfoContent:SignedXml.getKeyInfoContent
 });
 const xpath='//*[@Id="'+id+'"]';
 s.addReference({xpath,transforms:[cryptoAlgo.enveloped,cryptoAlgo.canonical],digestAlgorithm:cryptoAlgo.digest});
 // A SEFIN rejeita prefixos de namespace (E1228); assinatura envelopada com xmlns padrão.
 s.computeSignature(xmlText,{location:{reference:xpath,action:'after'}});
 const output=s.getSignedXml();
 if(!output.includes('Signature')||!output.includes(id))fail('Assinatura da DPS não foi gerada.');
 return output;
}
export function nationalPreview(payload,issuedAt=Date.now()){
 const s=settings(),missing=omissions(s);
 if(missing.length)fail('Configuração nacional incompleta.',400,missing);
 const {id,xmlText}=buildXml(payload,s,issuedAt);
 return {provider:'Sefin Nacional',environment:s.environment,idDps:id,xml:signedDps(xmlText,id),transmitted:false};
}
function extractValue(xmlText,name){
 const doc=new DOMParser().parseFromString(xmlText,'application/xml');
 const nodes=doc.getElementsByTagNameNS('*',name);
 return nodes[0]?.textContent?.trim()||'';
}
function expandXml(base64){
 if(!base64)return '';
 try{return gunzipSync(Buffer.from(base64,'base64')).toString('utf8');}
 catch{fail('XML retornado não pôde ser descompactado.',502);}
}
export async function consultNationalDps(id){
 // O atributo XML infDPS/@Id leva o prefixo DPS, mas o endpoint exige 42 algarismos.
 const match=/^(?:DPS)?(\d{42})$/.exec(trim(id));
 if(!match)fail('Identificador de DPS inválido: devem ser 42 algarismos.');
 const numeric=match[1],canonical='DPS'+numeric;
 const res=await http('GET','/dps/'+encodeURIComponent(numeric));
 const codigo=res.data?.erro?.codigo||res.data?.erros?.[0]?.codigo||null;
 if(res.status===404&&codigo==='E2404')return {found:false,idDps:canonical,httpStatus:404,codigo,dataHoraProcessamento:res.data?.dataHoraProcessamento||null};
 if(res.status<200||res.status>=300)fail('Falha ao consultar a DPS nacional (HTTP '+res.status+').',502,res.data);
 return {...res.data,found:true,idDps:canonical,httpStatus:res.status};
}
export async function consultNationalNfse(chave){
 chave=nationalKey(chave);
 if(!validNationalKey(chave))fail('Chave de acesso da NFS-e inválida (50 caracteres).');
 const res=await http('GET','/nfse/'+encodeURIComponent(chave));
 if(res.status<200||res.status>=300)fail('Falha ao consultar a NFS-e nacional (HTTP '+res.status+').',502,res.data);
 const xmlContent=expandXml(res.data.nfseXmlGZipB64);
 const info=new DOMParser().parseFromString(xmlContent,'application/xml').getElementsByTagNameNS('*','infNFSe')[0];
 const xmlKey=nationalKey(info?.getAttribute('Id'));
 if(!info||xmlKey!==chave)fail('XML nacional não corresponde à chave solicitada.',502);
 return {...res.data,xml:xmlContent,numero:extractValue(xmlContent,'nNFSe'),chaveAcesso:xmlKey};
}

const cancellationsInFlight=new Set();
const cancellationType='101101';
function cancellationKey(value){
 const key=nationalKey(value);
 if(!/^\d{50}$/.test(key))fail('Chave nacional inválida: são necessários 50 algarismos.');
 return key;
}
function cancelParameters(payload){
 const key=cancellationKey(payload?.chaveAcesso);
 const code=trim(payload?.codigo),reason=trim(payload?.motivo).replace(/\s+/g,' ');
 const number=trim(payload?.numero);
 if(payload?.confirmado!==true||!/^\d+$/.test(number))fail('Confirme expressamente a NFS-e que será cancelada.');
 if(!['1','2','9'].includes(code))fail('Motivo de cancelamento inválido.');
 if([...reason].length<15||[...reason].length>255||/[\u0000-\u001f\u007f]/.test(reason))fail('Descreva o motivo com 15 a 255 caracteres.');
 return {key,code,reason,number};
}
function cancellationRequestXml({key,code,reason},cnpj,issuedAt){
 const id='PRE'+key+cancellationType;
 const xmlText='<pedRegEvento xmlns="'+docNamespace+'" versao="1.02"><infPedReg Id="'+id+'">'+
 tag('tpAmb','1')+tag('verAplic','BRCONDOS-2.0')+tag('dhEvento',localTime(issuedAt))+
 tag('CNPJAutor',cnpj)+tag('chNFSe',key)+'<e101101>'+tag('xDesc','Cancelamento de NFS-e')+
 tag('cMotivo',code)+tag('xMotivo',reason)+'</e101101></infPedReg></pedRegEvento>';
 return {id,xmlText};
}
function confirmedCancellation(data,key){
 if(Number(data?.tipoAmbiente)!==1||!data?.eventoXmlGZipB64)fail('Evento sem confirmação fiscal de produção.',502);
 const content=expandXml(data.eventoXmlGZipB64);
 const doc=new DOMParser().parseFromString(content,'application/xml');
 const info=doc.getElementsByTagNameNS(docNamespace,'infEvento')[0];
 const request=info?.getElementsByTagNameNS(docNamespace,'infPedReg')[0];
 const get=(node,name)=>node?.getElementsByTagNameNS(docNamespace,name)[0]?.textContent?.trim()||'';
 const eventId=info?.getAttribute('Id')||'';
 if(!info||!request||eventId!=='EVT'+key+cancellationType+'001'||
    get(request,'chNFSe')!==key||get(request,'tpAmb')!=='1'||
    !request.getElementsByTagNameNS(docNamespace,'e101101')[0]||Number(get(info,'nSeqEvento'))!==1||
    !get(info,'dhProc'))fail('O XML do evento não comprova o cancelamento da chave solicitada.',502);
 return {cancelado:true,chaveAcesso:key,eventId,xml:content,codigo:get(request,'cMotivo'),motivo:get(request,'xMotivo'),dataCancelamento:get(info,'dhProc')};
}
export async function consultNationalCancellation(chave){
 const key=cancellationKey(chave);
 const res=await http('GET','/nfse/'+key+'/eventos/'+cancellationType+'/1');
 if(res.status===404&&Number(res.data?.tipoAmbiente)===1&&res.data?.dataHoraProcessamento&&!res.data?.eventoXmlGZipB64){
  return {cancelado:false,httpStatus:404,chaveAcesso:key,dataHoraProcessamento:res.data.dataHoraProcessamento};
 }
 if(res.status<200||res.status>=300)fail('Consulta de cancelamento inconclusiva (HTTP '+res.status+').',502,res.data);
 return confirmedCancellation(res.data,key);
}
export async function cancelNational(payload){
 const h=nationalHealth(),s=settings();
 if(!h.ready)fail('Cancelamento nacional indisponível: configuração de produção incompleta.',409);
 const p=cancelParameters(payload);
 if(cancellationsInFlight.has(p.key))fail('Uma solicitação para esta NFS-e está em andamento. Consulte o evento.',409);
 cancellationsInFlight.add(p.key);
 try{
  // Confere o documento autorizado, o emitente e o número antes de qualquer POST.
  const note=await consultNationalNfse(p.key);
  const doc=new DOMParser().parseFromString(note.xml,'application/xml');
  const info=doc.getElementsByTagNameNS(docNamespace,'infNFSe')[0];
  const issuer=info?.getElementsByTagNameNS(docNamespace,'emit')[0];
  const issuerCnpj=issuer?.getElementsByTagNameNS(docNamespace,'CNPJ')[0]?.textContent?.trim();
  if(note.numero!==p.number||issuerCnpj!==s.cnpj||extractValue(note.xml,'tpAmb')!=='1')fail('Número, emitente ou ambiente da NFS-e não correspondem à solicitação.',409);
  const prior=await consultNationalCancellation(p.key);
  if(prior.cancelado)return {...prior,jaCancelada:true};
  const clock=nationalIssueTime(prior);
  const prepared=cancellationRequestXml(p,s.cnpj,clock.issuedAt);
  const signed=signedDps(prepared.xmlText,prepared.id);
  let res;
  try{res=await http('POST','/nfse/'+p.key+'/eventos',JSON.stringify({pedidoRegistroEventoXmlGZipB64:gzipSync(Buffer.from(signed,'utf8')).toString('base64')}));}
  catch(e){fail('Envio sem confirmação. Consulte o cancelamento antes de qualquer nova tentativa.',409,{precisaConferir:true});}
  if(res.status>=200&&res.status<300){
   try{return confirmedCancellation(res.data,p.key);}
   catch{const verified=await consultNationalCancellation(p.key);if(verified.cancelado)return verified;fail('O retorno não confirmou o cancelamento. Consulte o evento.',409,{precisaConferir:true});}
  }
  // Um erro/duplicidade não prova que o evento não existe. Consulta novamente.
  const verified=await consultNationalCancellation(p.key);
  if(verified.cancelado)return {...verified,jaCancelada:true};
  const messages=(res.data?.erros||[res.data?.erro]).filter(Boolean).map(e=>[e.codigo,e.descricao||e.mensagem,e.complemento].filter(Boolean).join(' - '));
  fail('Cancelamento não confirmado (HTTP '+res.status+'). '+messages.join('; '),res.status>=500?502:422);
 }finally{cancellationsInFlight.delete(p.key);}
}

const emissionsInFlight=new Set();
export async function emitNational(payload){
 const h=nationalHealth();
 if(!h.ready)fail('Emissão nacional bloqueada: parâmetros fiscais e homologação pendentes.',409,h.missing);
 // Novembro já tem documentos emitidos fora do sistema; liberar apenas o ciclo confirmado.
 if(!/^2026-12-\d{2}$/.test(trim(payload?.competencia)))fail('A emissão está liberada somente para dezembro/2026. Novembro precisa de conciliação e janeiro/2027 de validação do novo layout.',409);
 const preview=nationalPreview(payload);
 if(emissionsInFlight.has(preview.idDps))fail('Esta DPS já está sendo processada. Consulte antes de reenviar.',409);
 emissionsInFlight.add(preview.idDps);
 try{
 // Consulta obrigatória da DPS antes de transmitir; retornos inconclusivos não são reenviados.
 let prior;
 try{prior=await consultNationalDps(preview.idDps);}
 catch(e){fail('A consulta prévia da DPS falhou antes da transmissão. Nenhuma DPS foi enviada.',502,{idDps:preview.idDps,preflightOnly:true,causa:e?.message,retorno:e?.details||null});}
 if(prior.found){
  return {sucesso:false,precisaConferir:true,jaExistente:true,idDps:preview.idDps,
    chaveAcesso:prior.chaveAcesso||'',mensagem:'DPS já cadastrada no Portal Nacional. Consulte a nota antes de qualquer reenvio.'};
 }
 // Ressinar a mesma DPS depois de consultar a hora oficial da SEFIN; não altera competência nem identidade.
 let prepared;
 try{
  const clock=nationalIssueTime(prior);
  prepared=nationalPreview(payload,clock.issuedAt);
  if(prepared.idDps!==preview.idDps)fail('Identidade da DPS mudou após a consulta.',409);
 }catch(e){fail('A DPS não foi transmitida. Não foi possível sincronizar a hora de emissão.',502,{idDps:preview.idDps,preflightOnly:true,causa:e.message});}
 let res;
 try{
  res=await http('POST','/nfse',JSON.stringify({dpsXmlGZipB64:gzipSync(Buffer.from(prepared.xml,'utf8')).toString('base64')}));
 }catch(e){
  // Em perda de conexão é impossível afirmar se a Sefin concluiu a emissão.
  fail('Envio sem confirmação conclusiva. Consulte a DPS antes de qualquer nova tentativa.',409,{idDps:preview.idDps,causa:e?.message});
 }
 const data=res.data||{};
 if(res.status<200||res.status>=300){
  return {sucesso:false,provider:'Sefin Nacional',httpStatus:res.status,idDps:preview.idDps,
    erros:(Array.isArray(data.erros)?data.erros:(data.erro?[data.erro]:[])).map(e=>({codigo:e.codigo||e.Codigo||e.code, mensagem:e.mensagem||e.Mensagem||e.descricao||e.Descricao||e.message, correcao:e.correcao||e.Correcao||e.complemento||e.Complemento})),mensagem:data.mensagem||data.message||'DPS rejeitada.',response:data};
 }
 if(!data.chaveAcesso&&!data.nfseXmlGZipB64){
  return {sucesso:false,precisaConferir:true,idDps:preview.idDps,
    mensagem:'Retorno sem documento fiscal: consulte a DPS antes de reenviar.',response:data};
 }
 const signedXml=expandXml(data.nfseXmlGZipB64);
 const info=new DOMParser().parseFromString(signedXml,'application/xml').getElementsByTagNameNS('*','infNFSe')[0];
 const key=nationalKey(data.chaveAcesso||info?.getAttribute('Id'));
 if(!validNationalKey(key)||!info||nationalKey(info.getAttribute('Id'))!==key)return {sucesso:false,precisaConferir:true,idDps:preview.idDps,chaveAcesso:validNationalKey(key)?key:'',mensagem:'Retorno sem chave/XML nacional consistente; consulte a DPS.'};
 return {sucesso:true,provider:'Sefin Nacional',idDps:preview.idDps,
  chaveAcesso:key,
  numero:extractValue(signedXml,'nNFSe'),xml:signedXml,response:{ambiente:h.environment}};
 }finally{emissionsInFlight.delete(preview.idDps);}
}
/** Teste técnico autorizado: consulta nota real somente por GET; POST EXCLUSIVO em produção restrita. */
export async function testNationalHomologation(){
 const key=nationalKey(env('NFSE_NACIONAL_TEST_KEY'));
 if(!validNationalKey(key))fail('Chave de uma nota anterior não configurada para teste.');
 const source=await http('GET','/nfse/'+key,null,{baseUrl:'https://sefin.nfse.gov.br/SefinNacional',timeoutMs:20000});
 if(source.status!==200||!source.data?.nfseXmlGZipB64)fail('Não foi possível obter documento de teste anterior.',502);
 const original=expandXml(source.data.nfseXmlGZipB64);
 const doc=new DOMParser().parseFromString(original,'application/xml');
 const dps=doc.getElementsByTagNameNS('*','infDPS')[0],toma=dps?.getElementsByTagNameNS('*','toma')[0];
 if(!toma)fail('Tomador da nota anterior não localizado.');
 const read=(node,name)=>node?.getElementsByTagNameNS('*',name)[0]?.textContent?.trim()||'';
 const addr=toma.getElementsByTagNameNS('*','end')[0];
 const payload={numeroRps:String(Date.now()),competencia:localTime().slice(0,10),valor:1,aliquotaPct:0,
  discriminacao:'TESTE DE HOMOLOGAÇÃO SEM VALIDADE FISCAL - Honorários Administrativos',
  tomador:{documento:read(toma,'CNPJ')||read(toma,'CPF'),nome:read(toma,'xNome'),endereco:read(addr,'xLgr'),
   numero:read(addr,'nro'),complemento:read(addr,'xCpl'),bairro:read(addr,'xBairro'),cep:read(addr,'CEP'),
   codigoMunicipio:read(addr,'cMun')}};
 const prestAnterior=dps?.getElementsByTagNameNS('*','prest')[0];
 const s={...settings(),environment:'homologacao',informarIm:false};
 const missing=omissions(s);if(missing.length)fail('Configuração incompleta para homologação.',400,missing);
 const {id,xmlText}=buildXml(payload,s);
 const signed=signedDps(xmlText,id);
 if(!signed.includes('<tpAmb>2</tpAmb>'))fail('Proteção: teste deve ser em produção restrita.');
 const baseUrl='https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional';
 const result=await http('POST','/nfse',JSON.stringify({dpsXmlGZipB64:gzipSync(Buffer.from(signed,'utf8')).toString('base64')}),{baseUrl,timeoutMs:30000});
 const data=result.data||{};
 const errorText=v=>String(v??'').replace(/\d{11,}/g,'[identificador]').slice(0,350);
 const errors=Array.isArray(data.erros)?data.erros.map(e=>{
  if(typeof e==='string')return {descricao:errorText(e)};
  const normalized=Object.fromEntries(Object.entries(e||{}).map(([k,v])=>[k.toLowerCase(),v]));
  return {codigo:errorText(normalized.codigo||normalized.code),descricao:errorText(normalized.descricao||normalized.mensagem||normalized.message||normalized.description),complemento:errorText(normalized.complemento||normalized.correcao||normalized.detail||normalized.details),campos:Object.keys(normalized)};
 }):[];
 return {ambiente:'homologacao',httpStatus:result.status,sucesso:result.status>=200&&result.status<300&&!!data.chaveAcesso&&!!data.nfseXmlGZipB64,erros:errors,
  mensagem:errors.length?'Rejeição em homologação':String(data.mensagem||data.message||'').slice(0,200),semValidadeFiscal:true,notaAnteriorInformavaIM:!!read(prestAnterior,'IM')};
}

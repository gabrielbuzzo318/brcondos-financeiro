import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { nationalHealth, testNationalConnection, testNationalHomologation, nationalPreview, emitNational, consultNationalDps, consultNationalNfse, cancelNational, consultNationalCancellation } from './nfse-nacional.js';
import {
  buildGissPreview,
  cancelarNfseGiss,
  consultarLoteRpsGiss,
  consultarNfsePorNumeroGiss,
  consultarNfsePorRpsGiss,
  consultarNfsePorRpsEndpointGiss,
  emitirNfseGiss,
  getGissConfigStatus,
  testGissWsdl
} from './giss.js';
import {
  consultarBoletoSicredi,
  consultarBoletosLiquidadosDiaSicredi,
  getSicrediConfigStatus,
  registrarBoletoSicredi,
  testSicredi
} from './sicredi.js';
import { gerarBoletoPdf } from './boleto-pdf.js';
import { gerarReceiptPdf } from './receipt-pdf.js';
import {
  adoptSession,
  authConfig,
  getCurrentUser,
  loginWithPassword,
  logoutSession,
  markFirstAccessDone,
  requestFirstAccess,
  requestPasswordRecovery,
  requireAuth,
  requirePageAuth,
  requireWriteAccess
} from './auth-server.js';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const GISS_HISTORY_SERVICE_URL = 'https://ws-sjrp.giss.com.br/service-ws/nf/nfse-ws';

app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));

const APP_USER = String(process.env.APP_USER || '').trim();
const APP_PASSWORD = String(process.env.APP_PASSWORD || '').trim();
function safeEqual(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
function basicAuth(req, res, next) {
  if (!APP_USER || !APP_PASSWORD || req.path === '/health' || req.path.startsWith('/api/auth/')) return next();
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Basic ')) {
    try {
      const [user, ...rest] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
      const pass = rest.join(':');
      if (safeEqual(user, APP_USER) && safeEqual(pass, APP_PASSWORD)) return next();
    } catch {}
  }
  res.set('WWW-Authenticate', 'Basic realm="BRCONDOS Financeiro"');
  return res.status(401).send('Autenticação necessária.');
}
app.use(basicAuth);

const route = fn => async (req, res) => {
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json(data);
  } catch (err) {
    const status = Number(err?.status || 500);
    res.status(status).json({ error: err?.message || 'Erro interno.', details: err?.details ?? null });
  }
};

app.get('/health', (_req, res) => res.json({ ok: true, service: 'brcondos-financeiro' }));

// Rotas públicas de autenticação.
app.get('/api/auth/config', route(() => authConfig()));
app.post('/api/auth/login', route((req, res) => loginWithPassword(req.body, res)));
app.post('/api/auth/adopt-session', route((req, res) => adoptSession(req.body, res)));
app.post('/api/auth/first-access', route(req => requestFirstAccess(req.body)));
app.post('/api/auth/forgot-password', route(req => requestPasswordRecovery(req.body)));
app.post('/api/auth/logout', route((req, res) => logoutSession(req, res)));
app.get('/api/auth/me', requireAuth, route((req, res) => getCurrentUser(req, res)));
app.post('/api/auth/first-access-complete', requireAuth, route((req, res) => markFirstAccessDone(req, res)));

// Todas as integrações bancárias/fiscais exigem uma sessão válida.
app.use('/api/nfse', requireAuth);
app.use('/api/boletos', requireAuth);

// Portal Nacional: rotas separadas; o histórico da GISS fica intacto.
app.get('/api/nfse/nacional/health', route(() => nationalHealth()));
app.get('/api/nfse/nacional/test', route(() => testNationalConnection()));
app.post('/api/nfse/nacional/preview', route(req => nationalPreview(req.body || {})));
app.post('/api/nfse/nacional/emitir', requireWriteAccess, route(req => emitNational(req.body || {})));
app.get('/api/nfse/nacional/dps/:id', route(req => consultNationalDps(req.params.id)));
app.get('/api/nfse/nacional/nfse/:chave', route(req => consultNationalNfse(req.params.chave)));

app.get('/api/nfse/nacional/nfse/:chave/cancelamento', route(req => consultNationalCancellation(req.params.chave)));
app.post('/api/nfse/nacional/cancelar', requireWriteAccess, requireRecentNfsePassword, route(async req => {
  const payload=req.body||{};
  const key=String(payload.chaveAcesso||'');
  const number=String(payload.numero||'');
  const locate=snapshot=>{
    const raw=snapshot?.data?.storage?.brcondos_nfse;
    const rows=Array.isArray(raw)?raw:JSON.parse(raw||'[]');
    const matches=rows.filter(x=>String(x.nationalKey||'').replace(/^NFS/,'')===key&&String(x.nfseNumber||'')===number);
    if(matches.length!==1||!['emitida_nfse','cancelada_nfse'].includes(matches[0].status)){
      const err=new Error('A nota não corresponde a um documento fiscal único na base compartilhada. Atualize os dados.');err.status=409;throw err;
    }
    return {rows,row:matches[0]};
  };
  locate(await getSharedState(req));
  const event=await cancelNational(payload);
  if(!event.cancelado)return event;
  // Persiste a confirmação oficial na base central, mesmo se a aba se fechar.
  // Em conflito, relê a revisão e modifica somente o registro de chave/numero exatos.
  for(let attempt=0;attempt<3;attempt++){
    try{
      const snapshot=await getSharedState(req);
      const {rows,row}=locate(snapshot);
      Object.assign(row,{status:'cancelada_nfse',cancelDate:event.dataCancelamento,cancelCode:event.codigo,cancelReason:event.motivo,nationalCancelEventId:event.eventId,nationalCancelXml:event.xml,nationalCancelPending:false,lastError:''});
      snapshot.data.storage.brcondos_nfse=JSON.stringify(rows);
      await putSharedState(req,{data:snapshot.data,baseRevision:snapshot.updated_at});
      return {...event,sharedSaved:true};
    }catch(e){if(e.status!==409||attempt===2)return {...event,sharedSaved:false};}
  }
  return {...event,sharedSaved:false};
}));

app.get('/api/nfse/nacional/pdf/:chave',async(req,res)=>{
 try{
  const source=await consultNationalNfse(req.params.chave);
  const {gerarEspelhoNfseNacional}=await import('./nfse-nacional-pdf.js');
  const result=await gerarEspelhoNfseNacional({xml:source.xml,expectedKey:source.chaveAcesso,expectedNumber:String(req.query.numero||''),expectedRps:String(req.query.rps||'')});
  res.set({'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="NFSE-'+String(result.numero).replace(/[^0-9]/g,'')+'-espelho.pdf"','Cache-Control':'private, no-store','Content-Length':String(result.buffer.length)});
  return res.send(result.buffer);
 }catch(e){return res.status(Number(e.status||500)).json({error:e.message||'Não foi possível gerar PDF da NFS-e.'});}
});

app.get('/api/nfse/health', route(() => getGissConfigStatus()));
app.get('/api/nfse/wsdl-test', route(() => testGissWsdl()));
app.post('/api/nfse/preview', route(req => buildGissPreview(req.body, { sign: String(req.query.assinar || '') === '1' })));
app.post('/api/nfse/emitir', requireWriteAccess, route(req => emitirNfseGiss(req.body)));
app.post('/api/nfse/cancelar', requireWriteAccess, route(req => cancelarNfseGiss({numero:req.body?.numero,codigo:req.body?.codigo})));
app.get('/api/nfse/consultar-lote', route(req => consultarLoteRpsGiss(req.query.protocolo)));
app.get('/api/nfse/consultar-numero', route(req => consultarNfsePorNumeroGiss({ numero: req.query.numero, pagina: req.query.pagina })));
app.get('/api/nfse/consultar-rps', route(req => consultarNfsePorRpsGiss({ numero: req.query.numero, serie: req.query.serie, tipo: req.query.tipo })));
app.get('/api/nfse/consultar-rps-historico', route(req => consultarNfsePorRpsEndpointGiss({
  numero: req.query.numero,
  serie: req.query.serie || 'RPS',
  tipo: req.query.tipo || 1,
  serviceUrl: GISS_HISTORY_SERVICE_URL
})));

app.post('/api/receipts/pdf', requireAuth, async (req, res) => {
  try {
    const payload=req.body?.payload||req.body||{};
    const pdf=await gerarReceiptPdf(payload);
    const client=String(payload.client||'CLIENTE').replace(/[\\/:*?"<>|\r\n\t]+/g,'-').replace(/\s+/g,' ').trim().slice(0,90)||'CLIENTE';
    const nr=String(payload.receiptNumber||'SEM NUMERO').replace(/[\\/:*?"<>|\r\n\t]+/g,'-').replace(/\s+/g,' ').trim();
    const valor=Number(payload.value||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
    const fileName=`${client} - RECIBO ${nr.replace('/','-')} - R$ ${valor}.pdf`;
    res.set({
      'Content-Type':'application/pdf',
      'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length':String(pdf.length),
      'Cache-Control':'private, no-store'
    });
    res.send(pdf);
  } catch (err) {
    res.status(Number(err?.status||500)).json({error:err?.message||'Erro ao gerar PDF do recibo.'});
  }
});

app.get('/api/boletos/health', route(() => getSicrediConfigStatus()));
app.get('/api/boletos/test', route(() => testSicredi()));
app.post('/api/boletos', requireWriteAccess, route(req => registrarBoletoSicredi(req.body)));
app.post('/api/boletos/pdf', async (req, res) => {
  try {
    const pdf = await gerarBoletoPdf(req.body || {});
    const nossoNumero = String(req.body?.nossoNumero || '').replace(/\D/g, '') || 'sicredi';
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="boleto-sicredi-${nossoNumero}.pdf"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store'
    });
    res.send(pdf);
  } catch (err) {
    const status = Number(err?.status || 500);
    res.status(status).json({ error: err?.message || 'Erro ao gerar PDF do boleto.', details: err?.details ?? null });
  }
});
app.get('/api/boletos/liquidados-dia', route(req => consultarBoletosLiquidadosDiaSicredi(req.query.dia,req.query.pagina)));
app.get('/api/boletos/:nossoNumero', route(req => consultarBoletoSicredi(req.params.nossoNumero)));

// O HTML financeiro contém dados e nunca é servido sem sessão válida.
app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/login.html', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get(['/', '/index.html'], requirePageAuth, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get(/.*/, requirePageAuth, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

async function rawWsdlDiagnostic() {
  const pfx = fs.readFileSync(config.giss.certPfxPath);
  const url = new URL(config.giss.wsdlUrl);
  return await new Promise((resolve, reject) => {
    const req = https.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      pfx,
      passphrase: config.giss.certPassword,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      headers: { 'User-Agent': 'BRCONDOS-Financeiro/1.0' }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode || 0,
          contentType: String(res.headers['content-type'] || ''),
          preview: text.slice(0, 500).replace(/\s+/g, ' ')
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`BRCONDOS online na porta ${PORT}`);

  // Diagnóstico somente leitura (GET) das APIs nacionais; NUNCA transmite DPS.
  if (process.env.NFSE_NACIONAL_HOMOLOG_TEST === '1') {
    testNationalHomologation().then(d=>console.log('NACIONAL HOMOLOGACAO DPS:', JSON.stringify(d)))
      .catch(e=>console.error('NACIONAL HOMOLOGACAO DPS: erro', String(e?.message||e), JSON.stringify(e?.details||null)));
  }
  if (process.env.NFSE_NACIONAL_STARTUP_TEST === '1') {
    testNationalConnection().then(d => {
      console.log('NACIONAL TESTE SEM EMISSAO:', JSON.stringify({
        ambiente:d.environment,sefin:d.sefin,sefinProbes:d.sefinProbes,adn:d.parametros,adnEventos:d.adnEventos,dpsProbe:d.dpsProbe,pdfProbe:d.pdfProbe,
        configurado:d.configured,emissaoHabilitada:d.enabled
      }));
    }).catch(e => console.error('NACIONAL TESTE SEM EMISSAO: falha',String(e?.message||e)));
  }

  if (String(process.env.GISS_STARTUP_TEST || '') === '1') {
    const status = getGissConfigStatus();
    console.log(`GISS config: ${status.configured ? 'OK' : 'INCOMPLETA'}`);

    if (status.configured) {
      try {
        const raw = await rawWsdlDiagnostic();
        console.log(`GISS RAW WSDL: HTTP ${raw.status} | ${raw.contentType} | ${raw.preview}`);
      } catch (err) {
        console.error(`GISS RAW WSDL: FALHOU - ${err?.message || 'erro desconhecido'}`);
      }

      try {
        const result = await testGissWsdl();
        console.log(`GISS WSDL: OK (${(result.metodos || []).length} método(s) detectado(s))`);
      } catch (err) {
        const detail = err?.details ? ` | ${String(err.details).slice(0, 300)}` : '';
        console.error(`GISS WSDL: FALHOU - ${err?.message || 'erro desconhecido'}${detail}`);
      }
    }
  }
});

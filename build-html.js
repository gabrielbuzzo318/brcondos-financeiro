import fs from 'node:fs';
import path from 'node:path';
import { faturamentoAdmInstrucao } from './boleto-instrucoes.js';

const root = process.cwd();
const partsDir = path.join(root, 'webparts');
const publicDir = path.join(root, 'public');
const output = path.join(publicDir, 'index.html');

const expected = Array.from({ length: 36 }, (_, i) => `part${String(i).padStart(2, '0')}.txt`);
const missing = expected.filter(name => !fs.existsSync(path.join(partsDir, name)));
if (missing.length) {
  throw new Error(`Frontend incompleto. Faltam: ${missing.join(', ')}`);
}

fs.mkdirSync(publicDir, { recursive: true });
let html = expected.map(name => fs.readFileSync(path.join(partsDir, name), 'utf8')).join('');

const frontendPatches=['webpatch-auth.js','webpatch.js','webpatch-finaliza-historico.js','webpatch-retry-v3.js','webpatch-giss-authoritative-20260826.js','webpatch-giss-pendentes-v1.js','webpatch-sicredi-status.js','webpatch-sicredi-pdf.js','webpatch-apagar-nav.js','webpatch-cnpj.js','webpatch-ui-fixes.js','webpatch-reports-excel.js','webpatch-report-click-guard.js','webpatch-fluxo-money.js','webpatch-brand-logo.js','webpatch-dashboard-nav.js','webpatch-supplier-autofill.js','webpatch-dre-accounts.js','webpatch-filter-persistence.js','webpatch-francesinha.js','webpatch-payable-save-fix.js','webpatch-dre-notes.js','webpatch-backup.js','webpatch-fluxo-saldo-diario.js','webpatch-dre-detalhes.js','webpatch-dre-encargos.js','webpatch-dre-anexos.js','webpatch-dre-resultado-cor.js','webpatch-dre-groups.js','webpatch-dre-closing.js','webpatch-dre-pdf.js','webpatch-plano-layout.js','webpatch-plano-reconcile.js','webpatch-plano-manual-save-fix.js','webpatch-nf-avulsa.js','webpatch-nfse-password.js','webpatch-nfse-pdf-modal.js','webpatch-boleto-actions.js','webpatch-boleto-status.js','webpatch-boleto-relatorio-status.js','webpatch-fluxo-periodo-limpo.js','webpatch-session-timeout.js','webpatch-inadimplencias.js','webpatch-giss-processing.js','webpatch-client-hide-ibge.js','webpatch-nfse-sem-ibge-manual.js','webpatch-menu-alertas.js','webpatch-dashboard-home.js','webpatch-layout-fullwidth.js','webpatch-dashboard-recent.js','webpatch-dashboard-upcoming.js','webpatch-dashboard-data-fix.js','webpatch-payables-filter-navigation.js','webpatch-payables-download-all.js','webpatch-billing-download-all.js','webpatch-dre-percentual-receita.js','webpatch-dre-excel-history.js','webpatch-dashboard-inadimplencia-fix.js','webpatch-royalties-group.js','webpatch-payable-flow-consistency.js','webpatch-francesinha-any-date.js','webpatch-fluxo-plano-digitavel.js','webpatch-quick-account-group-required.js','webpatch-payable-plan-search.js','webpatch-fluxo-category-save.js','webpatch-dre-month-lock.js','webpatch-category-canonicalize.js','webpatch-plano-grupos-dre-estrutura.js','webpatch-dre-excel-acumulado.js','webpatch-contabilidade-download-all.js','webpatch-reembolsos-v2.js','webpatch-reembolsos-v2-relatorio-cards.js','webpatch-reembolsos-pdf-fix.js','webpatch-contract-expiry-alert.js','webpatch-payable-delete-tombstone.js','webpatch-payable-payment-confirmation.js','webpatch-billing-xlsx-v2.js','webpatch-billing-split-nfse-receipt.js','webpatch-billing-client-aliases.js','webpatch-receipts-competence-kpis.js','webpatch-nfse-cancel.js','webpatch-sicredi-consult-all.js','webpatch-boleto-partial-payment.js','webpatch-sicredi-liquidation-crosscheck.js','webpatch-boleto-delete-tombstone.js','webpatch-dre-whatsapp.js','webpatch-receipts-reference.js','webpatch-nfse-nacional.js'];

for (const patchName of frontendPatches) {
  const patchPath = path.join(root, patchName);
  if (!fs.existsSync(patchPath)) continue;
  let patch = fs.readFileSync(patchPath, 'utf8').trim();
  if (patchName === 'webpatch.js') {
    patch = patch.replace('/api/nfse/consultar-rps?numero=', '/api/nfse/consultar-rps-historico?numero=');
  }
  const marker = html.lastIndexOf('</script>');
  if (marker < 0) throw new Error(`Não encontrei </script> para aplicar ${patchName}.`);
  html = `${html.slice(0, marker)}\n${patch}\n${html.slice(marker)}`;
}

// A prévia local usa a mesma regra das instruções do PDF e do Sicredi.
const boletoScriptEnd=html.lastIndexOf('</script>');
if(boletoScriptEnd<0)throw new Error('Script do boleto não encontrado.');
html=html.slice(0,boletoScriptEnd)+'\n'+faturamentoAdmInstrucao.toString()+'\n'+html.slice(boletoScriptEnd);

fs.writeFileSync(output, html, 'utf8');

const loginSource = path.join(root, 'login.html');
if (!fs.existsSync(loginSource)) throw new Error('Tela de login não encontrada.');
let loginHtml = fs.readFileSync(loginSource, 'utf8');
loginHtml = loginHtml.replace('</head>', '<style>.login-links{display:none!important}</style>\n</head>');

for(const patchName of ['webpatch-brand-logo.js','webpatch-dashboard-nav.js']){
  const patchPath=path.join(root,patchName);
  if(!fs.existsSync(patchPath))continue;
  const patch=fs.readFileSync(patchPath,'utf8').trim();
  loginHtml=loginHtml.replace('</body>',`<script>\n${patch}\n</script>\n</body>`);
}

fs.writeFileSync(path.join(publicDir, 'login.html'), loginHtml, 'utf8');

if (!html.includes('<!DOCTYPE html>') || !html.includes('</html>')) {
  throw new Error('HTML remontado parece inválido.');
}

console.log(`Frontend BRCONDOS montado: ${html.length} caracteres.`);
console.log('Tela pública de login publicada.');

import { writeFileSync } from 'node:fs';
import ExcelJS from 'exceljs';

export default async function run(page, ui) {
  const log = [];
  await page.fill('#login-usuario', 'admin');
  await page.fill('#login-senha', 'Kreo2aA3XxhzU8EnHQMi1etI');
  await page.click('#form-login button[type=submit]');
  await page.waitForSelector('#app:not([hidden])', { timeout: 10000 });
  log.push('login ok');
  await page.click('a[data-pagina="relatorios"]');
  await page.waitForTimeout(400);
  await page.click('#btn-importar-rel');
  await page.waitForTimeout(300);
  log.push('modal visível: ' + await page.evaluate(() => !!document.querySelector('#modal-importar[open]')));

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Movimentações');
  sheet.columns = [
    { header: 'Data', key: 'data' }, { header: 'Tipo', key: 'tipo' }, { header: 'Categoria', key: 'categoria' },
    { header: 'Descrição', key: 'descricao' }, { header: 'Valor (R$)', key: 'valor' }, { header: 'Status', key: 'status' },
    { header: 'Vencimento', key: 'vencimento' }, { header: 'Forma de pagamento', key: 'forma' }, { header: 'Observações', key: 'obs' }
  ];
  sheet.addRow({ data: '20/11/2026', tipo: 'Receita', categoria: 'Leite', descricao: 'QA import', valor: 10.5, status: 'Pago', forma: 'pix', obs: 'qa-import-run' });
  writeFileSync('qa-import-test.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));

  await page.setInputFiles('#imp-arquivo', 'qa-import-test.xlsx');
  await page.click('#btn-imp-enviar');
  await page.waitForTimeout(2500);
  const box = await page.evaluate(() => document.querySelector('#imp-resultado')?.innerText || '(vazio/hidden)');
  log.push('resultado: ' + box);
  const toast = await page.evaluate(() => document.querySelector('#toast')?.innerText || '');
  log.push('toast: ' + toast);
  return { log };
}
